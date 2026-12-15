// closer-staging-already-released.test.mjs
//
// When a ticket's code is already inside the main branch, the staging release has nothing to
// merge: it only has to say WHICH number and WHICH point belong to this work. It is the line that ends up
// on the ticket and that the real release then promotes.
//
// Before, that number was looked up as «the latest prerelease tag from here on»: with two pieces of work
// released in a row it returns the OTHER one's, and production ships B's work with A's ticket.
// And the point was the work branch tip, which does not exist inside the main branch — the reader
// cannot go and double-check it.
//
// It is tested against the REAL script on throwaway repositories: what matters is what really ends up
// on the remote and what the script declares as evidence.
import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, mkdirSync, rmSync, writeFileSync, chmodSync} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const RELEASE = path.join(ROOT, 'skills/tickets-release-staging/scripts/release.sh')
const CHANGELOG = '# Changelog\n\n## [1.4.0]\n### Fixed\n- roba\n\n## [1.0.0]\n### Added\n- inizio\n'

const tempDirs = []
test.after(() => tempDirs.forEach((d) => rmSync(d, {recursive: true, force: true})))

function tmp(prefix) {
  const d = mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.push(d)
  return d
}

/** A real remote (bare) and a working copy, with main already carrying a CHANGELOG. */
function scenario() {
  const base = tmp('already-released-')
  const bare = path.join(base, 'origin.git')
  const dir = path.join(base, 'work')
  execFileSync('git', ['init', '-q', '--bare', bare])
  execFileSync('git', ['clone', '-q', bare, dir])
  const git = (...a) => execFileSync('git', ['-C', dir, ...a], {encoding: 'utf8'}).trim()
  git('config', 'user.email', 'test@test')
  git('config', 'user.name', 'Test')
  writeFileSync(path.join(dir, 'CHANGELOG.md'), CHANGELOG)
  git('add', '-A'); git('commit', '-q', '-m', 'base')
  git('push', '-q', 'origin', 'HEAD:refs/heads/main')
  git('fetch', '-q', 'origin')
  return {base, dir, bare, git}
}

/**
 * Ships a ticket: creates the branch, merges it into main with a merge commit and — if given
 * a number — writes it on THAT merge commit. Returns the branch tip (the approved
 * code) and the entry point.
 */
function ship(s, code, number, {fastForward = false} = {}) {
  const branch = `ticket/${code}`
  s.git('checkout', '-q', '-B', branch, 'origin/main')
  writeFileSync(path.join(s.dir, `${code}.md`), `the work of ${code}\n`)
  s.git('add', '-A'); s.git('commit', '-q', '-m', `work ${code}`)
  const approved = s.git('rev-parse', 'HEAD')
  s.git('push', '-q', 'origin', branch)

  s.git('checkout', '-q', '-B', 'integration', 'origin/main')
  s.git('merge', '-q', ...(fastForward ? ['--ff-only'] : ['--no-ff', '-m', `merge ${code}`]), approved)
  const entry = s.git('rev-parse', 'HEAD')
  s.git('push', '-q', 'origin', 'HEAD:refs/heads/main')
  if (number) { s.git('tag', number, entry); s.git('push', '-q', 'origin', number) }
  s.git('fetch', '-q', 'origin', '--tags')
  return {branch, approved, entry}
}

/** Fake `gh` and `cyi`: not needed here, but they must not be the machine's real ones either. */
function bench() {
  const b = tmp('already-released-bin-')
  mkdirSync(path.join(b, 'bin'), {recursive: true})
  for (const name of ['gh', 'cyi']) {
    const f = path.join(b, 'bin', name)
    writeFileSync(f, '#!/usr/bin/env bash\nexit 0\n')
    chmodSync(f, 0o755)
  }
  return path.join(b, 'bin')
}

function run(s, args) {
  try {
    return {exitCode: 0, text: execFileSync('bash', [RELEASE, ...args], {
      encoding: 'utf8', env: {...process.env, PATH: `${bench()}:${process.env.PATH}`},
    })}
  } catch (e) {
    return {exitCode: e.status, text: `${e.stdout ?? ''}${e.stderr ?? ''}`}
  }
}

const ARGS = (s, t, extra = []) =>
  ['--ticket', t.branch.replace('ticket/', ''), '--branch', t.branch, '--project', 'ABC',
   '--head-sha', t.approved, '--cwd', s.dir, ...extra]

/** The `tag:` / `commit:` line of the evidence, without surrounding spaces. */
const evidence = (text, field) => (text.match(new RegExp(`^\\s*${field}:\\s*(\\S+)`, 'm')) ?? [])[1]

// ── The heart of the ticket ──────────────────────────────────────────────────────────────────────

test('the number is this ticket\'s, not the one of the last released afterwards', () => {
  const s = scenario()
  const a = ship(s, 'ABC-1', 'v1.4.0-beta.1')
  ship(s, 'ABC-2', 'v1.5.0-beta.1')

  const r = run(s, ARGS(s, a, ['--tag', 'v1.4.0-beta.1']))
  assert.equal(r.exitCode, 0, r.text.slice(0, 900))
  assert.equal(evidence(r.text, 'tag'), 'v1.4.0-beta.1')
  assert.doesNotMatch(r.text, /v1\.5\.0-beta\.1/, 'it reported the other ticket\'s number')
})

test('the point is where the work entered, not the work branch tip', () => {
  const s = scenario()
  const a = ship(s, 'ABC-1', 'v1.4.0-beta.1')
  ship(s, 'ABC-2', 'v1.5.0-beta.1')
  assert.notEqual(a.entry, a.approved, 'the scenario does not tell the two points apart')

  const r = run(s, ARGS(s, a, ['--tag', 'v1.4.0-beta.1']))
  assert.equal(r.exitCode, 0, r.text.slice(0, 900))
  assert.equal(evidence(r.text, 'commit'), a.entry)
  assert.notEqual(evidence(r.text, 'commit'), a.approved)
})

// Without a merge commit the entry point IS the approved commit: there is nothing to look for, and
// answering «I do not know» here would mean leaving the ticket without evidence.
test('fast-forward: the point is the approved commit itself', () => {
  const s = scenario()
  const a = ship(s, 'ABC-1', 'v1.4.0-beta.1', {fastForward: true})
  assert.equal(a.entry, a.approved, 'the scenario is not a fast-forward')

  const r = run(s, ARGS(s, a, ['--tag', 'v1.4.0-beta.1']))
  assert.equal(r.exitCode, 0, r.text.slice(0, 900))
  assert.equal(evidence(r.text, 'commit'), a.approved)
  assert.equal(evidence(r.text, 'tag'), 'v1.4.0-beta.1')
})

// The dry-run exists to be believed. If it decides on a stale copy of the project it says one thing and
// the execution does another — and the reader has already trusted the former.
test('the dry-run looks at up-to-date data, not the stale copy on disk', () => {
  const s = scenario()
  const a = ship(s, 'ABC-1', 'v1.4.0-beta.1')

  // The copy on disk goes back to knowing nothing: neither that main moved, nor that the number exists.
  s.git('update-ref', 'refs/remotes/origin/main', s.git('rev-parse', `${a.entry}^1`))
  s.git('tag', '-d', 'v1.4.0-beta.1')

  const r = run(s, ARGS(s, a, ['--tag', 'v1.4.0-beta.1']))
  assert.equal(r.exitCode, 0, r.text.slice(0, 900))
  assert.match(r.text, /gia' rilasciato/)
  assert.equal(evidence(r.text, 'tag'), 'v1.4.0-beta.1')
})

// ── The missing number ───────────────────────────────────────────────────────────────────────────

test('without a staging channel no number is invented', () => {
  const s = scenario()
  const a = ship(s, 'ABC-1', null)

  const r = run(s, ARGS(s, a, ['--tag', 'v1.4.0-beta.1', '--execute']))
  assert.equal(r.exitCode, 0, r.text.slice(0, 900))
  assert.equal(evidence(r.text, 'tag'), '<nessuno>')
  assert.equal(execFileSync('git', ['-C', s.bare, 'tag'], {encoding: 'utf8'}).trim(), '',
    'it created a number on a repository where no staging runs')
})

test('with the channel, the number is cut on the entry point', () => {
  const s = scenario()
  const a = ship(s, 'ABC-1', null)
  // `config/deploy.yml` is what makes this a repository with a staging channel.
  mkdirSync(path.join(s.dir, 'config'), {recursive: true})
  writeFileSync(path.join(s.dir, 'config/deploy.yml'), 'service: test\n')

  const r = run(s, ARGS(s, a, ['--tag', 'v1.4.0-beta.1', '--execute']))
  assert.equal(r.exitCode, 0, r.text.slice(0, 900))
  assert.equal(evidence(r.text, 'tag'), 'v1.4.0-beta.1')

  const where = execFileSync('git', ['-C', s.bare, 'rev-parse', 'refs/tags/v1.4.0-beta.1^{commit}'],
    {encoding: 'utf8'}).trim()
  assert.equal(where, a.entry, 'the number is not on the entry point')
  assert.notEqual(where, a.approved)
})

// The number given by the caller has already been used: a free one of the SAME version is taken, never
// the other ticket's and never by moving the existing tag.
test('an already used number does not move: the next one of the same version is taken', () => {
  const s = scenario()
  const a = ship(s, 'ABC-1', 'v1.4.0-beta.1')
  mkdirSync(path.join(s.dir, 'config'), {recursive: true})
  writeFileSync(path.join(s.dir, 'config/deploy.yml'), 'service: test\n')
  // The CHANGELOG entry arrives NOW: the package to test is no longer the one already tagged.
  writeFileSync(path.join(s.dir, 'CHANGELOG.md'), CHANGELOG.replace('- roba', '- roba\n- e anche questo'))

  const r = run(s, ARGS(s, a, ['--tag', 'v1.4.0-beta.1', '--execute']))
  assert.equal(r.exitCode, 0, r.text.slice(0, 900))
  assert.equal(evidence(r.text, 'tag'), 'v1.4.0-beta.2')

  const old = execFileSync('git', ['-C', s.bare, 'rev-parse', 'refs/tags/v1.4.0-beta.1^{commit}'],
    {encoding: 'utf8'}).trim()
  assert.equal(old, a.entry, 'it moved the already published number')
  const fresh = execFileSync('git', ['-C', s.bare, 'rev-parse', 'refs/tags/v1.4.0-beta.2^{commit}'],
    {encoding: 'utf8'}).trim()
  assert.equal(evidence(r.text, 'commit'), fresh)
  assert.notEqual(fresh, a.entry, 'the new number does not carry the CHANGELOG entry that just landed')
})

// The starting number is the one the caller gave for THIS work, not the one found
// in the history: starting from the found one is exactly the mistake that puts another
// ticket's number on this one.
test('the new number starts from the one given for this work, not from the one found', () => {
  const s = scenario()
  const a = ship(s, 'ABC-1', 'v1.4.0-beta.1')
  mkdirSync(path.join(s.dir, 'config'), {recursive: true})
  writeFileSync(path.join(s.dir, 'config/deploy.yml'), 'service: test\n')
  writeFileSync(path.join(s.dir, 'CHANGELOG.md'), CHANGELOG.replace('- roba', '- roba\n- e anche questo'))

  // The caller declares `beta.7`: that is the number of this release.
  const r = run(s, ARGS(s, a, ['--tag', 'v1.4.0-beta.7', '--execute']))
  assert.equal(r.exitCode, 0, r.text.slice(0, 900))
  assert.equal(evidence(r.text, 'tag'), 'v1.4.0-beta.7')
  assert.doesNotMatch(r.text, /v1\.4\.0-beta\.2/, 'it derived the number from the one found in the history')
})

// On the first run the number ended up on the CHANGELOG commit FOLLOWING the entry point,
// not on the entry point. On retry the script looked for the tag only on the entry point, did not
// find it and cut another: two prerelease numbers for the same work, two staging deploys.
// This work's number can sit on the entry point or on one of its descendants inside main.
test('on retry it does not cut a second number if the work\'s one already sits on a descendant in main', () => {
  const s = scenario()
  mkdirSync(path.join(s.dir, 'config'), {recursive: true})
  writeFileSync(path.join(s.dir, 'config/deploy.yml'), 'service: test\n')
  s.git('add', '-A'); s.git('commit', '-q', '-m', 'staging channel'); s.git('push', '-q', 'origin', 'HEAD:refs/heads/main')
  const a = ship(s, 'ABC-1', null)
  // the release commit of the first run, with the number on it
  s.git('checkout', '-q', '-B', 'integration', 'origin/main')
  writeFileSync(path.join(s.dir, 'CHANGELOG.md'), CHANGELOG.replace('## [1.4.0]', '## [1.4.0] - 2026-09-02'))
  s.git('add', '-A'); s.git('commit', '-q', '-m', 'chore(release): v1.4.0-beta.1')
  s.git('push', '-q', 'origin', 'HEAD:refs/heads/main')
  s.git('tag', 'v1.4.0-beta.1', 'HEAD'); s.git('push', '-q', 'origin', 'v1.4.0-beta.1')
  s.git('fetch', '-q', 'origin', '--tags')

  const preview = run(s, ARGS(s, a, ['--tag', 'v1.4.0-beta.1']))
  assert.equal(preview.exitCode, 0, preview.text.slice(0, 900))
  assert.equal(evidence(preview.text, 'tag'), 'v1.4.0-beta.1')
  assert.doesNotMatch(preview.text, /taglierei/, 'the dry-run announces a second number')

  const r = run(s, ARGS(s, a, ['--tag', 'v1.4.0-beta.1', '--execute']))
  assert.equal(r.exitCode, 0, r.text.slice(0, 900))
  assert.equal(evidence(r.text, 'tag'), 'v1.4.0-beta.1')
  s.git('fetch', '-q', 'origin', '--tags')
  assert.deepEqual(s.git('tag', '--list', 'v1.4.0-beta.*').split('\n').filter(Boolean), ['v1.4.0-beta.1'])
})

// CYSK-49 — the retry got a NEW number (v1.5.0-beta.1) but the work already shipped to production
// inside the stable v1.4.0. Asking a CHANGELOG entry for 1.5.0 would re-release nothing new and stop the
// work forever: the stable release that carries it is the evidence.
test('work already inside a stable release reports that release, with no new entry or number', () => {
  const s = scenario()
  mkdirSync(path.join(s.dir, 'config'), {recursive: true})
  writeFileSync(path.join(s.dir, 'config/deploy.yml'), 'service: test\n')
  s.git('add', '-A'); s.git('commit', '-q', '-m', 'staging channel'); s.git('push', '-q', 'origin', 'HEAD:refs/heads/main')
  const a = ship(s, 'ABC-1', 'v1.4.0')

  const r = run(s, ARGS(s, a, ['--tag', 'v1.5.0-beta.1', '--execute']))
  assert.equal(r.exitCode, 0, r.text.slice(0, 900))
  assert.equal(evidence(r.text, 'tag'), 'v1.4.0')
  assert.equal(evidence(r.text, 'commit'), a.entry)
  assert.deepEqual(execFileSync('git', ['-C', s.bare, 'tag'], {encoding: 'utf8'}).trim().split('\n'), ['v1.4.0'],
    'it cut a new number for work already in production')
})

test('a local-only stable tag never proves that the approved work was published', () => {
  const s = scenario()
  const a = ship(s, 'ABC-1')
  s.git('tag', 'v1.4.0', a.entry)
  const r = run(s, ARGS(s, a, ['--tag', 'v1.5.0-beta.1']))
  assert.equal(r.exitCode, 0, r.text.slice(0, 900))
  assert.notEqual(evidence(r.text, 'tag'), 'v1.4.0')
})

test('the evidence identifies the stable commit even when it follows the merge', () => {
  const s = scenario()
  const a = ship(s, 'ABC-1')
  const b = ship(s, 'ABC-2', 'v1.4.0')
  const r = run(s, ARGS(s, a, ['--tag', 'v1.5.0-beta.1', '--execute']))
  assert.equal(r.exitCode, 0, r.text.slice(0, 900))
  assert.equal(evidence(r.text, 'tag'), 'v1.4.0')
  assert.equal(evidence(r.text, 'commit'), b.entry)
  assert.doesNotMatch(r.text, /Next: verify staging/)
})
