// closer-staging-release-files-merge.test.mjs — CYSK-35.
//
// A ticket's worktree is not the truth about CHANGELOG.md: it is born when the ticket is born and never
// moves again, while the base branch moves on. As long as `fold_release_files` took the worktree file
// and wrote it over the base, every line written there in the meantime disappeared — on 2026-09-02 release
// v0.140.0-beta.1 deleted the 0.139.0 section from the base branch, nine already published entries.
//
// Here that case is reproduced on a real repository: no stubs, because what must be tested is precisely
// how the script treats the object database.
import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, rmSync, writeFileSync, readFileSync} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const RELEASE = path.join(ROOT, 'skills/tickets-release-staging/scripts/release.sh')

const tempDirs = []
test.after(() => tempDirs.forEach((d) => rmSync(d, {recursive: true, force: true})))

// A real changelog is long: the two hands almost always write in different places, and the three-way
// merge keeps both. The lines in between serve this purpose — with three lines in all every addition
// touches the same area and `git merge-file` has no context to tell them apart.
const HISTORY = Array.from({length: 12}, (_, i) => `## [0.13${i}.0] - 2026-08-0${(i % 9) + 1}\n\n- voce vecchia ${i}\n`).join('\n')
const PUBLISHED_SECTION = '## [0.139.0] - 2026-09-02\n\n- nove voci gia pubblicate\n'

/**
 * A repository with the history of the real case: a base branch that moved AFTER the ticket
 * split off, and a worktree stuck before that.
 */
function repoWithAdvancedBase({worktree, base, ancestor}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'cysk35-'))
  tempDirs.push(dir)
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], {encoding: 'utf8'})
  git('init', '-q', '-b', 'main', '.')
  git('config', 'user.email', 'test@test')
  git('config', 'user.name', 'Test')

  writeFileSync(path.join(dir, 'CHANGELOG.md'), ancestor)
  git('add', '-A')
  git('commit', '-q', '-m', 'common ancestor')
  const splitPoint = git('rev-parse', 'HEAD').trim()

  // The base branch moves on: a version was released while the ticket was being worked on.
  writeFileSync(path.join(dir, 'CHANGELOG.md'), base)
  git('add', '-A')
  // `--allow-empty`: in the «the base did not touch the file» case this commit changes nothing, and
  // that is exactly the history to build — a base branch that moved on with OTHER things.
  git('commit', '-q', '--allow-empty', '-m', 'release 0.139.0 on the base branch')
  const baseRef = git('rev-parse', 'HEAD').trim()

  // The ticket branch stays split off from the ancestor, and the worktree holds its version of the file.
  git('checkout', '-q', '-b', 'ticket/CYSK-35', splitPoint)
  writeFileSync(path.join(dir, 'CHANGELOG.md'), worktree)
  git('add', '-A')
  git('commit', '-q', '-m', 'ticket work')

  return {dir, git, baseRef}
}

/**
 * The two functions are extracted from the script instead of running it whole: `release.sh` wants a ticket,
 * a tag and `gh`, and none of those says anything about how files are folded. The text is the
 * real one, read from the file — if someone renames the functions this test stops finding them, which is the
 * right behaviour.
 */
function scriptFunctions() {
  const lines = readFileSync(RELEASE, 'utf8').split('\n')
  const from = lines.findIndex((r) => r.startsWith('fold_changelog_insertions() {'))
  const to = lines.findIndex((r, i) => i > from && r === '}' && lines[i + 2]?.startsWith('fold_release_files() {'))
  const end = lines.findIndex((r, i) => i > to && r === '}')
  assert.ok(from >= 0 && to > from && end > to, 'fold_changelog_insertions/fold_merge_file/fold_release_files not found in release.sh')
  return lines.slice(from, end + 1).join('\n')
}

/** Runs fold_release_files as the script runs it, and returns the outcome and the produced commit. */
function fold({dir, baseRef}, preamble = '') {
  const command = [
    'set -uo pipefail',
    preamble,
    `CWD=${JSON.stringify(dir)}`,
    'RELEASE_FILES=(CHANGELOG.md .claude-plugin/plugin.json)',
    'die() { printf "%b\\n" "release: $2" >&2; exit "$1"; }',
    scriptFunctions(),
    `cd ${JSON.stringify(dir)}`,
    `fold_release_files ${JSON.stringify(baseRef)} "chore(release): test"`,
  ].join('\n')
  try {
    const out = execFileSync('bash', ['-c', command], {encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe']})
    return {ok: true, commit: out.trim()}
  } catch (e) {
    return {ok: false, stderr: `${e.stderr ?? ''}${e.stdout ?? ''}`}
  }
}

function changelogAt({dir}, commit) {
  return execFileSync('git', ['-C', dir, 'show', `${commit}:CHANGELOG.md`], {encoding: 'utf8'})
}

test('the section published on the base branch survives the release', () => {
  // The base branch published a version at the top; the ticket wrote at the bottom, where the staging
  // release puts its own notes. They are two different spots of the same file: the merge keeps everything.
  const repo = repoWithAdvancedBase({
    ancestor: `# Changelog\n\n## [Unreleased]\n\n${HISTORY}`,
    base: `# Changelog\n\n## [Unreleased]\n\n${PUBLISHED_SECTION}\n${HISTORY}`,
    worktree: `# Changelog\n\n## [Unreleased]\n\n${HISTORY}\n## [0.128.0] - 2026-07-01\n\n- voce scritta dal ticket\n`,
  })

  const result = fold(repo)
  assert.ok(result.ok, `the release stopped: ${result.stderr ?? ''}`)

  const output = changelogAt(repo, result.commit)
  assert.match(output, /nove voci gia pubblicate/u, 'the already published section was deleted by the release')
  assert.match(output, /voce scritta dal ticket/u, 'the ticket entry did not reach the release')
})

test('the 2026-09-02 case: both write at the top, the release stops instead of deleting', () => {
  // It is the real story: the ticket moves its entries under the new version, at the top of the file, and in the
  // meantime the base branch published its own there. The two writes overlap and nobody can
  // guess the right order — but stopping is the only outcome that does not lose the nine published entries.
  const repo = repoWithAdvancedBase({
    ancestor: `# Changelog\n\n## [Unreleased]\n\n- voce del ticket\n\n${HISTORY}`,
    base: `# Changelog\n\n## [Unreleased]\n\n${PUBLISHED_SECTION}\n${HISTORY}`,
    worktree: `# Changelog\n\n## [Unreleased]\n\n## [0.140.0-beta.1] - 2026-09-02\n\n- voce del ticket\n\n${HISTORY}`,
  })

  const result = fold(repo)
  assert.equal(result.ok, false, 'it chose by itself which version to lose instead of stopping')
  assert.match(result.stderr, /stesse righe/u, 'the reason does not say what happened')
  assert.match(result.stderr, /Unisci .* nel ramo del ticket/u, 'the reason does not say how to get out of it')
})

test('LAB-172: both only add a new version section at the top, the release keeps both, newest first', () => {
  // Two tickets released minutes apart: main published 0.141.0 at the top while this release folded
  // 0.142.0 into the same spot. Nothing was removed on either side, so keeping both loses nothing;
  // the only question is the order, and the version numbers answer it.
  const repo = repoWithAdvancedBase({
    ancestor: `# Changelog\n\n## [Unreleased]\n\n${HISTORY}`,
    base: `# Changelog\n\n## [Unreleased]\n\n## [0.141.0] - 2026-10-07\n\n- released by the other ticket\n\n${HISTORY}`,
    worktree: `# Changelog\n\n## [Unreleased]\n\n## [0.142.0] - 2026-10-07\n\n- this ticket\n\n${HISTORY}`,
  })

  const result = fold(repo)
  assert.ok(result.ok, `the release stopped: ${result.stderr ?? ''}`)
  const output = changelogAt(repo, result.commit)
  const newer = output.indexOf('## [0.142.0]')
  const older = output.indexOf('## [0.141.0]')
  assert.ok(newer > 0 && older > newer, 'both sections must be there, the newer version on top')
  assert.match(output, /released by the other ticket/u)
  assert.match(output, /this ticket/u)
})

// git 2.43 (Ubuntu 24.04, the lab machine) moves the blank line the two inserted sections share out of
// the conflict, so `merge-file --union` glues the second heading to the first section's last line. The shim
// rebuilds that output on any git: the real union, then the blank line before the base's section removed.
const GIT_243_UNION = `git() {
  if [ "$1" = merge-file ] && [ "$2" = --union ]; then
    command git "$@" || return
    awk '{ lines[NR] = $0 } END { for (i = 1; i <= NR; i++) if (!(lines[i] == "" && lines[i + 1] ~ /^## \\[0\\.141\\.0\\]/)) print lines[i] }' "$3" > "$3.tmp" && mv "$3.tmp" "$3"
    return 0
  fi
  command git "$@"
}`

test('LAB-194: the union of git 2.43 drops the blank line between the two new sections, the release still keeps both', () => {
  const repo = repoWithAdvancedBase({
    ancestor: `# Changelog\n\n## [Unreleased]\n\n${HISTORY}`,
    base: `# Changelog\n\n## [Unreleased]\n\n## [0.141.0] - 2026-10-07\n\n- released by the other ticket\n\n${HISTORY}`,
    worktree: `# Changelog\n\n## [Unreleased]\n\n## [0.142.0] - 2026-10-07\n\n- this ticket\n\n${HISTORY}`,
  })

  const result = fold(repo, GIT_243_UNION)
  assert.ok(result.ok, `the release stopped: ${result.stderr ?? ''}`)
  assert.match(changelogAt(repo, result.commit), /- this ticket\n\n## \[0\.141\.0\]/u, 'the two sections must stay apart by one blank line')
})

// CYAU-254 — the LAB-194 blank-line repair ran over the whole file: an OLD heading published without a blank
// line before it got one, the byte-for-byte check saw history changed and the release stopped (CYRA-873).
test('CYAU-254: an old heading without a blank line before it stays as published', () => {
  const tight = `${HISTORY}- last old entry\n## [0.120.0] - 2026-07-01\n\n- glued heading\n`
  const repo = repoWithAdvancedBase({
    ancestor: `# Changelog\n\n## [Unreleased]\n\n${tight}`,
    base: `# Changelog\n\n## [Unreleased]\n\n## [0.141.0] - 2026-10-07\n\n- released by the other ticket\n\n${tight}`,
    worktree: `# Changelog\n\n## [Unreleased]\n\n## [0.142.0] - 2026-10-07\n\n- this ticket\n\n${tight}`,
  })

  const result = fold(repo, GIT_243_UNION)
  assert.ok(result.ok, `the release stopped: ${result.stderr ?? ''}`)
  const output = changelogAt(repo, result.commit)
  assert.match(output, /- last old entry\n## \[0\.120\.0\]/u, 'the published history must not change')
  assert.match(output, /- this ticket\n\n## \[0\.141\.0\]/u, 'the two new sections must stay apart by one blank line')
})

test('both add at the top but the base already published a HIGHER version: the release stops', () => {
  // Keeping both would put an older version above a newer one: the order is wrong, so a person decides.
  const repo = repoWithAdvancedBase({
    ancestor: `# Changelog\n\n## [Unreleased]\n\n${HISTORY}`,
    base: `# Changelog\n\n## [Unreleased]\n\n## [0.150.0] - 2026-10-07\n\n- released by the other ticket\n\n${HISTORY}`,
    worktree: `# Changelog\n\n## [Unreleased]\n\n## [0.142.0] - 2026-10-07\n\n- this ticket\n\n${HISTORY}`,
  })

  const result = fold(repo)
  assert.equal(result.ok, false, 'it published versions out of order')
})

test('both add at the top but the base also rewrote an old entry: the release stops', () => {
  // A change outside the conflict is merged silently by Git; keeping both new sections on top of it would
  // hide it. Only pure additions of whole new sections are kept, anything else goes to a person.
  const repo = repoWithAdvancedBase({
    ancestor: `# Changelog\n\n## [Unreleased]\n\n${HISTORY}`,
    base: `# Changelog\n\n## [Unreleased]\n\n## [0.141.0] - 2026-10-07\n\n- released by the other ticket\n\n${HISTORY.replace('- voce vecchia 3', '- voce riscritta 3')}`,
    worktree: `# Changelog\n\n## [Unreleased]\n\n## [0.142.0] - 2026-10-07\n\n- this ticket\n\n${HISTORY}`,
  })

  const result = fold(repo)
  assert.equal(result.ok, false, 'it kept both new sections over an unrelated rewrite of a published entry')
})

test('when the base branch did not touch the file, the worktree goes through as before', () => {
  const repo = repoWithAdvancedBase({
    ancestor: `# Changelog\n\n## [Unreleased]\n\n${HISTORY}`,
    base: `# Changelog\n\n## [Unreleased]\n\n${HISTORY}`,
    worktree: `# Changelog\n\n## [Unreleased]\n\n- voce scritta dal ticket\n\n${HISTORY}`,
  })

  const result = fold(repo)
  assert.ok(result.ok, `the release stopped: ${result.stderr ?? ''}`)
  assert.match(changelogAt(repo, result.commit), /voce scritta dal ticket/u)
})
