// lockfile.test.mjs — lockfile.sh regenerates pnpm-lock.yaml without running any repository code.
//
// The guardrails refuse `pnpm` in a session (it can run package scripts), so a dependency bump could not
// update its lockfile and the work blocked. This trusted script runs the one safe form only.
import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {chmodSync, mkdtempSync, readFileSync, realpathSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const LOCKFILE = path.join(ROOT, 'skills/tickets-implement/scripts/lockfile.sh')

function setup(branch, {lock = true} = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'cyi-lock-'))
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], {encoding: 'utf8', stdio: 'pipe'})
  git('init', '--quiet', '--initial-branch', branch)
  git('-c', 'user.email=test@example.invalid', '-c', 'user.name=Test', 'commit', '--quiet', '--allow-empty', '--message', 'base')
  if (lock) writeFileSync(path.join(dir, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\n")
  const bin = mkdtempSync(path.join(tmpdir(), 'cyi-bin-'))
  const log = path.join(bin, 'calls.log')
  writeFileSync(path.join(bin, 'pnpm'), `#!/bin/sh\necho "$PWD|$*" >> "${log}"\necho "lockfileVersion: '9.0'\nchanged: true" > pnpm-lock.yaml\n`)
  chmodSync(path.join(bin, 'pnpm'), 0o755)
  return {dir, bin, log}
}

function run(dir, bin) {
  try {
    const stdout = execFileSync('bash', [LOCKFILE, '--cwd', dir], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: {...process.env, PATH: `${bin}:${process.env.PATH}`},
    })
    return {status: 0, stdout, stderr: ''}
  } catch (error) {
    return {status: error.status, stdout: error.stdout ?? '', stderr: error.stderr ?? ''}
  }
}

test('regenerates the lockfile with scripts and pnpmfile hooks off', () => {
  const {dir, bin, log} = setup('ticket/CYAU-211')
  const result = run(dir, bin)
  assert.equal(result.status, 0, result.stderr)
  const [cwd, args] = readFileSync(log, 'utf8').trim().split('|')
  assert.equal(realpathSync(cwd), realpathSync(dir))
  for (const flag of ['install', '--lockfile-only', '--ignore-scripts', '--ignore-pnpmfile']) assert.ok(args.split(' ').includes(flag), args)
  assert.deepEqual(JSON.parse(result.stdout), {refreshed: true, changed: true})
})

test('refuses a branch that is not the ticket\'s', () => {
  const {dir, bin} = setup('main')
  const result = run(dir, bin)
  assert.equal(result.status, 2)
  assert.match(result.stderr, /ticket/)
})

test('refuses a repository without pnpm-lock.yaml', () => {
  const {dir, bin} = setup('ticket/CYAU-211', {lock: false})
  const result = run(dir, bin)
  assert.equal(result.status, 2)
  assert.match(result.stderr, /pnpm-lock\.yaml/)
})
