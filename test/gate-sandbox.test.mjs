import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'
import test from 'node:test'
import {gateSandbox, resolveRunner} from '../skills/tickets-implement/scripts/gate-sandbox.mjs'

const GATE = join(dirname(fileURLToPath(import.meta.url)), '../skills/tickets-implement/scripts/gate.mjs')

test('gate commands run inside an empty-environment, network-isolated sandbox', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'gate-sandbox-'))
  try {
    const command = gateSandbox('printf test', [], cwd)
    assert.equal(command.cmd, '/usr/bin/bwrap')
    assert.ok(command.args.includes('--unshare-all'))
    assert.ok(command.args.includes('--clearenv'))
    assert.deepEqual(command.env, {PATH: '/usr/bin:/bin'})
    assert.ok(!command.args.some((value, index) => value === '--ro-bind' && command.args[index + 1] === '/'))
    assert.deepEqual(command.args.slice(-4), ['--', '/bin/sh', '-c', 'printf test'])
  } finally {
    rmSync(cwd, {recursive: true, force: true})
  }
})

test('a runner runs as given inside the sandbox, with no extra binds or privileges', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'gate-sandbox-'))
  try {
    const plain = gateSandbox('true', [], cwd)
    const wrapped = gateSandbox('true', ['custom-runner', 'exec', '--'], cwd)
    assert.deepEqual(wrapped.args.slice(-7), ['--', 'custom-runner', 'exec', '--', '/bin/sh', '-c', 'true'])
    assert.deepEqual(wrapped.args.slice(0, wrapped.args.indexOf('--', 4)), plain.args.slice(0, plain.args.indexOf('--', 4)))
    assert.deepEqual(wrapped.env, plain.env)
  } finally {
    rmSync(cwd, {recursive: true, force: true})
  }
})

test('the host variable sets the runner when the command line does not', () => {
  assert.deepEqual(resolveRunner(undefined, {CLOSEYOURIT_GATE_RUNNER: 'wrap exec --'}), ['wrap', 'exec', '--'])
})

test('the command-line runner overrides the host variable, and empty means no runner', () => {
  assert.deepEqual(resolveRunner('other --', {CLOSEYOURIT_GATE_RUNNER: 'wrap exec --'}), ['other', '--'])
  assert.deepEqual(resolveRunner('', {CLOSEYOURIT_GATE_RUNNER: 'wrap exec --'}), [])
})

test('without a runner anywhere the command runs directly', () => {
  assert.deepEqual(resolveRunner(undefined, {}), [])
  assert.deepEqual(resolveRunner(undefined, {CLOSEYOURIT_GATE_RUNNER: '  '}), [])
})

test('a runner that cannot start in the sandbox stops the gate without a record: the check did not run', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'gate-sandbox-'))
  try {
    const result = spawnSync(process.execPath, [GATE, 'run', '--stage', 'unit', '--required', 'true', '--timeout', '30',
      '--runner', 'no-such-runner-here --', '--', 'true'], {cwd, encoding: 'utf8', env: {...process.env, CLOSEYOURIT_GATE_RUNNER: ''}})
    assert.equal(result.status, 2)
    assert.equal(result.stdout, '')
    assert.match(result.stderr, /cannot run in the sandbox: "no-such-runner-here"/)
  } finally {
    rmSync(cwd, {recursive: true, force: true})
  }
})
