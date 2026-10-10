// gate-command-file.test.mjs — the gate command arrives by file.
//
// A real gate command (`bin/rails test test/**`, `pnpm run lint --fix`) contains globs or
// variables, and the guardrails refuse those characters in any command: passing it after `--` cannot
// be typed. `--command-file` is the only workable channel, so it must handle errors too.
import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {mkdtempSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {gateSandbox} from '../skills/tickets-implement/scripts/gate-sandbox.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const GATE = path.join(ROOT, 'skills/tickets-implement/scripts/gate.mjs')
const WORK = mkdtempSync(path.join(tmpdir(), 'cyi-gate-'))
const probe = gateSandbox('exit 0', [], WORK)
const sandboxAvailable = spawnSync(probe.cmd, probe.args, {env: probe.env, timeout: 5000}).status === 0

/** Runs gate.mjs returning {status, stdout, stderr} without throwing. */
function runGate(args) {
  try {
    const stdout = execFileSync(process.execPath, [GATE, ...args], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']})
    return {status: 0, stdout, stderr: ''}
  } catch (error) {
    return {status: error.status, stdout: error.stdout ?? '', stderr: error.stderr ?? ''}
  }
}

test('runs the command read from the file', {skip: !sandboxAvailable}, () => {
  const file = path.join(WORK, 'ok.txt')
  writeFileSync(file, 'exit 0\n')
  const result = runGate(['run', '--stage', 'unit', '--required', 'true', '--timeout', '30', '--runner', '', '--command-file', file])
  assert.equal(result.status, 0)
  const record = JSON.parse(result.stdout)
  assert.equal(record.status, 'passed')
  assert.equal(record.stage, 'unit')
})

test('a failing command stays a failure, not a read error', {skip: !sandboxAvailable}, () => {
  const file = path.join(WORK, 'ko.txt')
  writeFileSync(file, 'exit 3\n')
  const result = runGate(['run', '--stage', 'lint', '--required', 'true', '--timeout', '30', '--runner', '', '--command-file', file])
  assert.equal(result.status, 0)
  const record = JSON.parse(result.stdout)
  assert.equal(record.status, 'failed')
  assert.equal(record.exitCode, 3)
})

test('fails closed without a working OS sandbox', {skip: sandboxAvailable}, () => {
  const file = path.join(WORK, 'sandbox-required.txt')
  writeFileSync(file, 'exit 0\n')
  const result = runGate(['run', '--stage', 'unit', '--required', 'true', '--runner', '', '--command-file', file])
  assert.equal(result.status, 0)
  assert.equal(JSON.parse(result.stdout).status, 'failed')
})

test('a missing file is a loud error, not a skipped check', () => {
  const result = runGate(['run', '--stage', 'unit', '--required', 'true', '--timeout', '30', '--command-file', path.join(WORK, 'missing.txt')])
  assert.equal(result.status, 2)
  assert.equal(result.stdout, '')
  assert.match(result.stderr, /cannot read --command-file/)
})

test('an empty file is a loud error', () => {
  const file = path.join(WORK, 'empty.txt')
  writeFileSync(file, '   \n')
  const result = runGate(['run', '--stage', 'unit', '--required', 'true', '--timeout', '30', '--command-file', file])
  assert.equal(result.status, 2)
  assert.equal(result.stdout, '')
  assert.match(result.stderr, /--command-file is empty/)
})

test('without a command or a file the message names both channels', () => {
  const result = runGate(['run', '--stage', 'unit', '--required', 'true', '--timeout', '30'])
  assert.equal(result.status, 2)
  assert.match(result.stderr, /--command-file/)
})
