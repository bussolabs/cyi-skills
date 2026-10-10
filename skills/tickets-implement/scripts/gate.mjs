#!/usr/bin/env node
// gate.mjs — deterministic quality-gate runner + verdict for the cyi:tickets-implement skill.
//
// The same gate the CloseYourIt agent host runs. The skill reads `.closeyourit/quality-gate.yml`
// (plain text) and drives this script per check; the script owns the DETERMINISM: run a check under a
// timeout in its own process group, and compute the verdict (the gate PASSES iff every REQUIRED check
// passed). Output never carries secrets: child stdout/stderr are drained and discarded.
//
// Usage:
//   gate.mjs run --stage <stage> --required <true|false> --timeout <sec> [--runner "<wrapper> <args>"]
//                (--command-file FILE | -- <command...>)
//     -> runs `<runner> sh -c "<command>"`, prints one JSON record {stage,required,status,exitCode,durationMs}
//     The runner is `--runner` when given, else CLOSEYOURIT_GATE_RUNNER, else none (the command runs
//     directly). Exit 2 without a record when the runner cannot run inside the sandbox: the check did not run.
//   gate.mjs evaluate            (reads a JSON array of records from stdin)
//     -> prints the verdict {passed,total,passedCount,skipped,failedRequired,failedAdvisory,reasons}

import {spawn, spawnSync} from 'node:child_process'
import {gateSandbox, resolveRunner} from './gate-sandbox.mjs'
import {readFileSync} from 'node:fs'

const STAGES = ['setup', 'unit', 'integration', 'lint', 'typecheck', 'security', 'full']
const KILL_GRACE_MS = 5000
const RUNNER_PROBE_TIMEOUT_MS = 10000

function fail(message) {
  process.stderr.write(`gate: ${message}\n`)
  process.exit(2)
}

function parseArgs(argv) {
  const out = {_: []}
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--') {
      out._ = argv.slice(i + 1)
      break
    }
    if (a.startsWith('--')) {
      const next = argv[i + 1]
      out[a.slice(2)] = next !== undefined && !next.startsWith('--') ? argv[++i] : 'true'
    }
  }
  return out
}

/** Reads the command from a file. A missing or empty file is a loud error: without a command there is no check. */
function readCommandFile(file) {
  let raw
  try {
    raw = readFileSync(file, 'utf8')
  } catch {
    fail(`cannot read --command-file: "${file}"`)
  }
  const command = raw.trim()
  if (!command) fail(`--command-file is empty: "${file}"`)
  return command
}

/**
 * A runner that cannot start inside the sandbox would make every check look failed although none ran.
 * Probe it first and stop without a record: the skill reports a gate that could not run, not a red one.
 */
function assertRunnerRuns(runner) {
  if (!runner.length) return
  const [bin] = runner
  if (!/^[\w./+-]+$/.test(bin)) fail(`the gate runner cannot run in the sandbox: "${bin}" (the check did not run)`)
  const probe = gateSandbox(`command -v ${bin}`, [])
  const result = spawnSync(probe.cmd, probe.args, {env: probe.env, stdio: 'ignore', timeout: RUNNER_PROBE_TIMEOUT_MS})
  if (result.status !== 0) fail(`the gate runner cannot run in the sandbox: "${bin}" (the check did not run)`)
}

/** Run one check in its own process group under a timeout. Resolves {status,exitCode,durationMs}. */
function runCheck({runner, command, timeoutSec}) {
  return new Promise((resolve) => {
    const {cmd, args, env} = gateSandbox(command, runner)
    const startedAt = Date.now()
    let timedOut = false
    let settled = false
    let timer
    const child = spawn(cmd, args, {stdio: ['ignore', 'pipe', 'pipe'], detached: true, env})

    const killGroup = (signal) => {
      const pid = child.pid
      if (typeof pid === 'number') {
        try {
          process.kill(-pid, signal)
          return
        } catch {
          /* group already gone */
        }
      }
      try {
        child.kill(signal)
      } catch {
        /* already dead */
      }
    }
    const kill = () => {
      killGroup('SIGTERM')
      setTimeout(() => killGroup('SIGKILL'), KILL_GRACE_MS)
    }
    const finish = (code) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      const durationMs = Date.now() - startedAt
      const status = timedOut ? 'timeout' : code === 0 ? 'passed' : 'failed'
      resolve({status, exitCode: code, durationMs})
    }

    child.stdout?.on('data', () => undefined) // drain + discard (no secrets in the record)
    child.stderr?.on('data', () => undefined)
    child.on('error', () => finish(null)) // ENOENT etc.
    child.on('close', (code) => finish(code))
    timer = setTimeout(() => {
      timedOut = true
      kill()
    }, timeoutSec * 1000)
  })
}

/** Verdict from check records. Ported from evaluateGate: passes iff every REQUIRED check passed. */
function evaluateGate(results) {
  const failedRequired = results
    .filter((r) => r.required && r.status !== 'passed')
    .map((r) => ({stage: r.stage, status: r.status}))
  const failedAdvisory = results
    .filter((r) => !r.required && r.status !== 'passed' && r.status !== 'skipped')
    .map((r) => ({stage: r.stage, status: r.status}))
  const passed = failedRequired.length === 0
  const passedCount = results.filter((r) => r.status === 'passed').length
  const skipped = results.filter((r) => r.status === 'skipped').length

  const reasons = []
  if (passed) {
    reasons.push(`Quality gate passed: ${passedCount}/${results.length} checks passed` +
      (failedAdvisory.length > 0 ? ` (${failedAdvisory.length} advisory failed, non-blocking)` : ''))
  } else {
    reasons.push(`Quality gate failed: ${failedRequired.length} required check(s) did not pass`)
    for (const f of failedRequired) reasons.push(`[${f.stage}] ${f.status}`)
  }
  return {passed, total: results.length, passedCount, skipped, failedRequired, failedAdvisory, reasons}
}

async function main() {
  const [mode, ...rest] = process.argv.slice(2)
  const print = (obj) => process.stdout.write(JSON.stringify(obj) + '\n')

  if (mode === 'run') {
    const args = parseArgs(rest)
    const stage = args.stage
    if (!STAGES.includes(stage)) fail(`unknown stage: "${stage}" (expected: ${STAGES.join(', ')})`)
    // A real gate command almost always contains globs, variables or braces (`bin/rails test test/**`),
    // and the guardrails refuse those characters in ANY command: passed with `--` it could not be typed.
    // `--command-file` carries it by file — the skill writes it in the worktree, where writes are
    // allowed — and the command line stays literal. `--` stays valid for the cases that fit.
    const command = args['command-file'] === undefined
      ? args._.join(' ').trim()
      : readCommandFile(args['command-file'])
    if (!command) fail('missing command: pass it after -- or via --command-file')
    const timeoutSec = Number(args.timeout || 300)
    if (!Number.isInteger(timeoutSec) || timeoutSec < 1 || timeoutSec > 3600) fail(`invalid timeout: "${args.timeout}"`)
    const runner = resolveRunner(args.runner, process.env)
    assertRunnerRuns(runner)
    const required = args.required !== 'false'
    const outcome = await runCheck({runner, command, timeoutSec})
    return print({stage, required, ...outcome})
  }

  if (mode === 'evaluate') {
    let raw = ''
    process.stdin.setEncoding('utf8')
    for await (const chunk of process.stdin) raw += chunk
    let records
    try {
      records = JSON.parse(raw)
    } catch {
      fail('stdin is not valid JSON (expected an array of check records)')
    }
    if (!Array.isArray(records)) fail('expected a JSON array of check records')
    return print(evaluateGate(records))
  }

  fail(`unknown mode: "${mode ?? ''}" (expected: run | evaluate)`)
}

main().catch((error) => fail(error.message))
