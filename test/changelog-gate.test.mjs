// changelog-gate.test.mjs — the gate that decides whether a version can go to production.
//
// The other tests in this repo read the scripts; this one RUNS them. It is needed because the defect that
// stopped a release could not be seen by reading the line: `git show … | grep -q` looks right, but
// `grep -q` exits at the first match and closes the pipe, `git show` dies of SIGPIPE (141) and `set -o pipefail`
// propagates it. The gate thus failed exactly when the entry EXISTED — the good case was the only one
// producing an error. No text inspection would have caught it: it must be tested on a real repository.
import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, writeFileSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const LIB = path.join(ROOT, 'skills/tickets-release-production/scripts/lib.sh')

/** A throwaway repository with a committed CHANGELOG, to query the gate on a real ref. */
function repoWithChangelog(body) {
  const dir = mkdtempSync(path.join(tmpdir(), 'closer-gate-'))
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], {stdio: 'pipe'})
  git('init', '-q', '.')
  git('config', 'user.name', 'test')
  git('config', 'user.email', 'test@example.com')
  writeFileSync(path.join(dir, 'CHANGELOG.md'), body)
  git('add', 'CHANGELOG.md')
  git('commit', '-q', '-m', 'changelog')
  return dir
}

/** The gate's result, as release.sh reads it: 0 = the entry is there. */
function gateExitCode(dir, version) {
  const script = `. ${JSON.stringify(LIB)}; changelog_has_version HEAD ${JSON.stringify(version)} ${JSON.stringify(dir)}`
  try {
    execFileSync('bash', ['-c', script], {stdio: 'pipe'})
    return 0
  } catch (error) {
    return error.status
  }
}

// The searched entry sits at the TOP with a lot of history below, on purpose: the defect shows only if
// `git show` still has something to write when `grep -q` has already finished. With a file that fits entirely in
// the pipe buffer (64 KB) the producer manages to finish and SIGPIPE never arrives — a small test
// CHANGELOG makes the test green even on broken code. The real one, after a year of
// releases, exceeds the buffer by far: here it is exceeded on purpose.
const CHANGELOG = [
  '# Changelog', '',
  '## [Unreleased]', '',
  '## [1.4.0] - 2026-08-09', '',
  '### Fixed', '- qualcosa', '',
  ...Array.from({length: 4000}, (_, i) =>
    `## [0.${i}.0] - 2026-01-01\n\n### Fixed\n\n- **Voce storica numero ${i}**: testo di riempimento perché una riga corta non basta a superare il buffer della pipe.\n`),
].join('\n')

test('the version present in the CHANGELOG passes the gate', () => {
  const dir = repoWithChangelog(CHANGELOG)
  try {
    assert.equal(gateExitCode(dir, '1.4.0'), 0, 'the gate rejects a version that is written in the CHANGELOG')
  } finally {
    rmSync(dir, {recursive: true, force: true})
  }
})

test('a version missing from the CHANGELOG does not pass the gate', () => {
  const dir = repoWithChangelog(CHANGELOG)
  try {
    assert.notEqual(gateExitCode(dir, '9.9.9'), 0, 'the gate lets through a version that is not in the CHANGELOG')
  } finally {
    rmSync(dir, {recursive: true, force: true})
  }
})

test('a missing CHANGELOG does not pass the gate (never a green light for a file that is not there)', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'closer-gate-empty-'))
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], {stdio: 'pipe'})
  git('init', '-q', '.')
  git('config', 'user.name', 'test')
  git('config', 'user.email', 'test@example.com')
  git('commit', '-q', '--allow-empty', '-m', 'empty')
  try {
    assert.notEqual(gateExitCode(dir, '1.4.0'), 0)
  } finally {
    rmSync(dir, {recursive: true, force: true})
  }
})
