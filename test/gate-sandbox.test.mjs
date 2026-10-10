import assert from 'node:assert/strict'
import {mkdtempSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import test from 'node:test'
import {gateSandbox} from '../skills/tickets-implement/scripts/gate-sandbox.mjs'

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

test('a caller cannot select an arbitrary privileged runner', () => {
  assert.throws(() => gateSandbox('true', ['custom-runner']), /Only the managed mise runner/)
})
