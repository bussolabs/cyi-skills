// deliver-remote-origin.test.mjs — CYSK-40.
//
// `deliver.sh` accepted any `--remote`: a ticket written for the purpose could make the agent push the
// private branch to a server that is not ours. Nothing ever passed that flag, so it is gone: the push
// goes to `origin`, written in the script, and any attempt to name another destination stops the
// delivery before anything is pushed.
import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DELIVER = path.join(ROOT, 'skills/tickets-implement/scripts/deliver.sh')

function executable(file, body) {
  writeFileSync(file, `#!/bin/sh\n${body}\n`)
  chmodSync(file, 0o755)
}

/** Runs deliver.sh with a git stub that only records what it was asked to do. */
function deliverWith(extraArgs) {
  const root = mkdtempSync(path.join(tmpdir(), 'cysk40-deliver-'))
  const bin = path.join(root, 'bin')
  const work = path.join(root, 'work')
  execFileSync('mkdir', ['-p', bin, work])
  const log = path.join(root, 'commands.log')
  const body = path.join(work, 'pr-body.md')
  writeFileSync(body, '## Riepilogo\nTest\n')
  executable(path.join(bin, 'git'), 'echo "git $*" >> "$COMMAND_LOG"')

  const run = spawnSync('bash', [
    DELIVER, '--ticket', 'CYSK-40', '--branch', 'ticket/CYSK-40', '--project', 'CYSK',
    '--gate-passed', '--body-file', body, '--cwd', work, ...extraArgs,
  ], {encoding: 'utf8', cwd: work, env: {...process.env, PATH: `${bin}:${process.env.PATH}`, COMMAND_LOG: log}})
  const commands = existsSync(log) ? readFileSync(log, 'utf8') : ''
  return {status: run.status, stderr: run.stderr, commands}
}

test('a delivery that names a push destination is refused before any push', () => {
  for (const remote of ['origin', 'https://evil.example/repo.git']) {
    const {status, stderr, commands} = deliverWith(['--remote', remote])
    assert.equal(status, 2, `--remote ${remote} was accepted (exit ${status})`)
    assert.match(stderr, /unknown arg: --remote/u)
    assert.doesNotMatch(commands, /git .*push/u, 'something was pushed anyway')
  }
})

test('the push destination is origin, written in the script, not a variable', () => {
  const source = readFileSync(DELIVER, 'utf8')
  assert.match(source, /git -C "\$CWD" push origin "\$BRANCH"/u)
  assert.doesNotMatch(source, /REMOTE/u, 'a remote variable is back in deliver.sh')
})
