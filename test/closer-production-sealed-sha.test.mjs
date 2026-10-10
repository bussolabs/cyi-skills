// closer-production-sealed-sha.test.mjs — CYSK-7.
//
// The last step, the one that puts a version in people's hands, decided by itself two things that
// nobody checked: which point to publish (without `--sha` it took the tip of the shared work,
// where other tickets' work had meanwhile landed) and whether staging had gone well (it was enough
// for the agent to write it: `--staging-green` was a sentence, not a check).
//
// It is tested here against the REAL script on throwaway repositories: what matters is what really ends up
// on the remote.
import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, mkdirSync, rmSync, writeFileSync, chmodSync} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const RELEASE = path.join(ROOT, 'skills/tickets-release-production/scripts/release.sh')
const CHANGELOG = '# Changelog\n\n## [1.4.0]\n### Fixed\n- roba\n'
const FAKE_SHA = '3f2a91c0d4e6b8079a1c5f3d2e7b4a6c8d0f1e29'

const tempDirs = []
test.after(() => tempDirs.forEach((d) => rmSync(d, {recursive: true, force: true})))

function tmp(prefix) {
  const d = mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.push(d)
  return d
}

/**
 * A real remote and a working copy. `sealed` is the point tested in staging; `later` is another
 * ticket's work that landed in the meantime — the one that must not ship.
 */
function scenario() {
  const base = tmp('cysk7-')
  const bare = path.join(base, 'origin.git')
  const dir = path.join(base, 'work')
  execFileSync('git', ['init', '-q', '--bare', bare])
  execFileSync('git', ['clone', '-q', bare, dir])
  const git = (...a) => execFileSync('git', ['-C', dir, ...a], {encoding: 'utf8'}).trim()
  git('config', 'user.email', 'test@test')
  git('config', 'user.name', 'Test')
  writeFileSync(path.join(dir, 'CHANGELOG.md'), CHANGELOG)
  writeFileSync(path.join(dir, 'provato.md'), 'the work tested in staging\n')
  git('add', '-A'); git('commit', '-q', '-m', 'tested work')
  const sealed = git('rev-parse', 'HEAD')
  git('push', '-q', 'origin', 'HEAD:refs/heads/main')

  writeFileSync(path.join(dir, 'arrivato-dopo.md'), 'another ticket\'s work\n')
  git('add', '-A'); git('commit', '-q', '-m', 'arrived later')
  const later = git('rev-parse', 'HEAD')
  git('push', '-q', 'origin', 'HEAD:refs/heads/main')
  git('fetch', '-q', 'origin', '--tags')
  return {base, dir, bare, git, sealed, later}
}

/** Fake `cyi`: the script writes the ticket comment through it, and it must not be the real one. */
function bench() {
  const b = tmp('cysk7-bin-')
  mkdirSync(path.join(b, 'bin'), {recursive: true})
  for (const name of ['cyi', 'gh']) {
    const f = path.join(b, 'bin', name)
    writeFileSync(f, '#!/usr/bin/env bash\nexit 0\n')
    chmodSync(f, 0o755)
  }
  return path.join(b, 'bin')
}

function run(args) {
  try {
    return {exitCode: 0, text: execFileSync('bash', [RELEASE, ...args], {
      encoding: 'utf8', env: {...process.env, PATH: `${bench()}:${process.env.PATH}`},
    })}
  } catch (e) {
    return {exitCode: e.status, text: `${e.stdout ?? ''}${e.stderr ?? ''}`}
  }
}

const ARGS = (s, extra = []) =>
  ['--ticket', 'CYRA-1', '--project', 'CYRA', '--tag', 'v1.4.0', '--cwd', s.dir, ...extra]

const remoteTags = (s) => execFileSync('git', ['-C', s.bare, 'tag'], {encoding: 'utf8'}).trim()
const tagTarget = (s, t) =>
  execFileSync('git', ['-C', s.bare, 'rev-parse', `refs/tags/${t}^{commit}`], {encoding: 'utf8'}).trim()
const evidence = (text, field) => (text.match(new RegExp(`^\\s*${field}:\\s*(\\S+)`, 'm')) ?? [])[1]

// ── The two decisions taken away ─────────────────────────────────────────────────────────────────

// «Staging is green» was a sentence from the agent, not a check. Removing it means the flag
// no longer exists: if it stayed accepted-and-ignored, whoever reads the old instructions would still believe
// it is good for something.
test('«staging is green» is no longer a permission: the flag does not exist', () => {
  const s = scenario()
  const r = run(ARGS(s, ['--sha', s.sealed, '--staging-green']))
  assert.equal(r.exitCode, 2)
  assert.match(r.text, /unknown arg: --staging-green/)
  assert.equal(remoteTags(s), '')
})

test('the point is no longer derived from a prerelease number: --from-tag does not exist', () => {
  const s = scenario()
  const r = run(ARGS(s, ['--from-tag', 'v1.4.0-beta.1']))
  assert.equal(r.exitCode, 2)
  assert.match(r.text, /unknown arg: --from-tag/)
  assert.equal(remoteTags(s), '')
})

// The heart of the ticket: without the hash nothing is published. Before, without it, the tip of main was published.
test('without --sha it publishes nothing: it no longer chooses by itself', () => {
  const s = scenario()
  const r = run(ARGS(s))
  assert.equal(r.exitCode, 2)
  assert.match(r.text, /manca --sha/)
  assert.equal(remoteTags(s), '')
})

test('an abbreviation is not a hash: it stops', () => {
  const s = scenario()
  const r = run(ARGS(s, ['--sha', s.sealed.slice(0, 12)]))
  assert.equal(r.exitCode, 2)
  assert.match(r.text, /40 caratteri/)
  assert.equal(remoteTags(s), '')
})

// ── What really ships ────────────────────────────────────────────────────────────────────────────

test('the sealed point ships, not the work that arrived later', () => {
  const s = scenario()
  assert.notEqual(s.sealed, s.later, 'the scenario does not tell the two points apart')

  const r = run(ARGS(s, ['--sha', s.sealed, '--execute']))
  assert.equal(r.exitCode, 0, r.text.slice(0, 900))
  assert.equal(tagTarget(s, 'v1.4.0'), s.sealed)
  assert.notEqual(tagTarget(s, 'v1.4.0'), s.later)

  // And the published content does not carry the other ticket's file.
  const content = execFileSync('git', ['-C', s.dir, 'ls-tree', '-r', '--name-only', 'refs/tags/v1.4.0'],
    {encoding: 'utf8'})
  assert.match(content, /provato\.md/)
  assert.doesNotMatch(content, /arrivato-dopo\.md/, 'work nobody tested shipped')
})

test('the evidence reports the received hash, not one chosen here', () => {
  const s = scenario()
  const r = run(ARGS(s, ['--sha', s.sealed, '--execute']))
  assert.equal(r.exitCode, 0, r.text.slice(0, 900))
  assert.equal(evidence(r.text, 'from'), s.sealed)
  assert.equal(evidence(r.text, 'commit'), s.sealed)
})

// A hash from another piece of work, or a staging release never merged: stop BEFORE tagging.
test('a hash outside the shared work stops everything before the irreversible part', () => {
  const s = scenario()
  const r = run(ARGS(s, ['--sha', FAKE_SHA, '--execute']))
  assert.equal(r.exitCode, 3)
  assert.match(r.text, /non fa parte di origin\/main/)
  assert.equal(remoteTags(s), '')
})

// Six projects out of eight never cut a prerelease: requiring one would mean that there
// production never starts again, ever.
test('no prerelease on the commit: production starts anyway', () => {
  const s = scenario()
  assert.equal(remoteTags(s), '', 'the scenario already has a prerelease number')
  const r = run(ARGS(s, ['--sha', s.sealed, '--execute']))
  assert.equal(r.exitCode, 0, r.text.slice(0, 900))
  assert.equal(remoteTags(s), 'v1.4.0')
})

// The dry-run exists to be believed: if it decides on stale remote refs it says one thing and
// the execution does another.
test('the dry-run refreshes before answering', () => {
  const s = scenario()
  // The copy on disk goes back to knowing nothing about main: without refreshing, the check «is this
  // commit part of the shared work?» cannot even be asked.
  s.git('update-ref', '-d', 'refs/remotes/origin/main')

  const r = run(ARGS(s, ['--sha', s.sealed]))
  assert.equal(r.exitCode, 0, r.text.slice(0, 900))
  assert.match(r.text, /\[dry-run\] git .* tag v1\.4\.0/)
  assert.equal(remoteTags(s), '', 'the dry-run published something')
})

// ── The instructions ─────────────────────────────────────────────────────────────────────────────

// The instructions are what the agent reads: if the command written there still carries the removed flags, the
// procedure always exits 2 and nobody understands why.
test('the instructions pass the received hash, and not the removed flags', () => {
  const skill = execFileSync('cat', [path.join(ROOT, 'skills/tickets-release-production/SKILL.md')], {encoding: 'utf8'})
  const commands = skill.split('\n').filter((l) => l.includes('scripts/release.sh --ticket'))
  assert.ok(commands.length >= 2, `expected the two commands (dry-run and execution), found ${commands.length}`)
  for (const c of commands) {
    assert.match(c, /--sha [0-9a-f]{40}/, `a command without the received hash: ${c.trim()}`)
    assert.doesNotMatch(c, /--staging-green|--from-tag/, `a command with a flag that no longer exists: ${c.trim()}`)
  }
  assert.match(skill, /rev-parse/, 'SKILL.md does not say where NOT to take the hash from')
})
