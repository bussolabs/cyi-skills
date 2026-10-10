// closer-staging-tag.test.mjs
//
// Two things the procedure said that were not true.
//
// The first: «the prerelease tag opens a channel reserved for testing». Only where the repository has one. On
// the others that tag published to everyone, or moved the «latest version» bookmark
// every machine follows, or did nothing without failing.
//
// The second: «released to staging», written without anyone having looked.
//
// Both are tested here against REAL scripts, with a fake `gh` in the PATH: what decides is the
// exit code and what gets printed, and reading the source would not prove it.
import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, mkdirSync, rmSync, writeFileSync, chmodSync} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const LIB = path.join(ROOT, 'skills/tickets-release-staging/scripts/lib.sh')

const tempDirs = []
test.after(() => tempDirs.forEach((d) => rmSync(d, {recursive: true, force: true})))

/** A real repository, with the desired remote, with or without config/deploy.yml and an instructions file. */
function repo({deploy = false, origin = 'git@github.com:example/library.git', instructions = null} = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'staging-tag-'))
  tempDirs.push(dir)
  const git = (...a) => execFileSync('git', ['-C', dir, ...a], {encoding: 'utf8'})
  git('init', '-q', '.')
  git('remote', 'add', 'origin', origin)
  if (deploy) {
    mkdirSync(path.join(dir, 'config'), {recursive: true})
    writeFileSync(path.join(dir, 'config/deploy.yml'), "service: x\n")
  }
  if (instructions) writeFileSync(path.join(dir, instructions.file), instructions.body)
  return dir
}

function channel(dir) {
  return execFileSync('bash', ['-c', `. ${JSON.stringify(LIB)}; staging_channel ${JSON.stringify(dir)}`],
    {encoding: 'utf8'}).trim()
}

/** A fake `gh`: it answers `run list` and `run view` with what it is given. */
function withGh(list, jobs) {
  const bench = mkdtempSync(path.join(os.tmpdir(), 'staging-tag-gh-'))
  tempDirs.push(bench)
  mkdirSync(path.join(bench, 'bin'), {recursive: true})
  const fake = path.join(bench, 'bin/gh')
  writeFileSync(fake, `#!/usr/bin/env bash
if [ "$2" = "list" ]; then printf '%s' ${JSON.stringify(list)}; exit ${list === '' ? 1 : 0}; fi
if [ "$2" = "view" ]; then printf '%s' ${JSON.stringify(jobs ?? '')}; exit ${jobs === undefined ? 1 : 0}; fi
exit 0
`)
  chmodSync(fake, 0o755)
  return path.join(bench, 'bin')
}

function proof(dir, list, jobs) {
  const bin = withGh(list, jobs)
  const r = execFileSync('bash', ['-c',
    `PATH=${JSON.stringify(bin)}:$PATH; . ${JSON.stringify(LIB)}; staging_proof abc123 ${JSON.stringify(dir)}; echo "RESULT=$?"`],
    {encoding: 'utf8'})
  return {exitCode: Number(r.match(/RESULT=(\d+)/)[1]), text: r.replace(/RESULT=\d+\n?/, '').trim()}
}

const GREEN = JSON.stringify([{databaseId: 42, conclusion: 'success', status: 'completed', event: 'push', headBranch: 'main'}])
const REAL_JOBS = JSON.stringify({jobs: [{conclusion: 'success'}, {conclusion: 'skipped'}]})

describe: {
  test('the channel: where a prerelease tag really goes', () => {
    assert.equal(channel(repo({deploy: true})), 'deploy')
    assert.equal(channel(repo({instructions: {file: 'AGENTS.md', body: '## CloseYourIt\n\nProject key: ABC\nStaging channel: beta\n'}})), 'beta')
    assert.equal(channel(repo({instructions: {file: 'CLAUDE.md', body: '# Notes\n\n## CloseYourIt\nStaging channel: beta\n'}})), 'beta')
    // Everything else: no channel. It is the common case, and the one where the tag
    // did damage instead of opening a staging run.
    assert.equal(channel(repo()), 'none')
    assert.equal(channel(repo({origin: 'git@github.com:example/beta-channel.git'})), 'none')
  })

  // The channel is DECLARED by the repository, never inferred from its remote or its folder: a worktree can be
  // called anything, and a guess would open a channel that does not exist.
  test('the beta channel is recognized only from the CloseYourIt section, not from the remote or another section', () => {
    assert.equal(channel(repo({origin: 'git@github.com:example/app-beta.git'})), 'none')
    assert.equal(channel(repo({instructions: {file: 'AGENTS.md', body: '## Other\nStaging channel: beta\n\n## CloseYourIt\nProject key: ABC\n'}})), 'none')
    assert.equal(channel(repo({instructions: {file: 'AGENTS.md', body: '## CloseYourIt\nStaging channel: none\n'}})), 'none')
  })

  test('a green check that ran something: go ahead, and say which one', () => {
    const r = proof(repo(), GREEN, REAL_JOBS)
    assert.equal(r.exitCode, 0)
    assert.match(r.text, /staging-proof: 42/)
  })

  // Green with all jobs skipped is green by construction: taking it at face value is the quietest
  // way of declaring tested what nobody tested.
  test('green but without having run anything counts as red, and calls a person', () => {
    const r = proof(repo(), GREEN, JSON.stringify({jobs: [{conclusion: 'skipped'}, {conclusion: 'skipped'}]}))
    assert.equal(r.exitCode, 3)
    assert.match(r.text, /non ha eseguito nessun lavoro/)
  })

  test('a red check: stop and ask a person', () => {
    const red = JSON.stringify([{databaseId: 7, conclusion: 'failure', status: 'completed', event: 'push', headBranch: 'main'}])
    const r = proof(repo(), red, REAL_JOBS)
    assert.equal(r.exitCode, 3)
  })

  // «No check exists here» is not «it went well»: go ahead, but say so plainly.
  test('no check configured: go ahead, writing it down', () => {
    const r = proof(repo(), '[]', REAL_JOBS)
    assert.equal(r.exitCode, 0)
    assert.match(r.text, /nessun controllo configurato/)
  })

  // «I could not look» is not a verdict on the work: retry, without disturbing anyone.
  test('the service does not answer: retry, call nobody', () => {
    assert.equal(proof(repo(), '', REAL_JOBS).exitCode, 4)
  })

  test('check still running: retry, do not conclude', () => {
    const running = JSON.stringify([{databaseId: 9, conclusion: null, status: 'in_progress', event: 'push', headBranch: 'main'}])
    assert.equal(proof(repo(), running, REAL_JOBS).exitCode, 4)
  })

  test('readable list but unreadable jobs: retry, do not conclude', () => {
    assert.equal(proof(repo(), GREEN, undefined).exitCode, 4)
  })
}

// The instructions are what the agent reads: if they do not name the field, nobody writes it and every
// network failure ends up in the pile of things waiting for a person — which stops being read.
test('the instructions say to mark as retryable what is not a verdict on the work', () => {
  const skill = execFileSync('cat', [path.join(ROOT, 'skills/tickets-release-staging/SKILL.md')], {encoding: 'utf8'})
  assert.match(skill, /"retryable": true/, 'SKILL.md does not name the field: the agent will never write it')
  assert.match(skill, /exits 4/i, 'SKILL.md does not tie the field to the outcome that requires it')
  // And the opposite, which matters just as much: on exit 3 the field must NOT be set, or a real red would be
  // retried forever without anyone looking at it.
  assert.match(skill, /On exit 3[\s\S]{0,200}no `retryable`/, 'SKILL.md does not say that on exit 3 the field must not be set')
})
