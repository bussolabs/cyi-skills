// autopilot-sync-main.test.mjs — sync-main.sh brings origin/main INTO the ticket branch, never the other way.
//
// LAB-154: the branch fell 6 releases behind main; the retry, forbidden to merge, copied main's files and
// CHANGELOG section by hand, and staging refused to fold it. A real merge keeps Git's ancestry, so the
// release sees what main already has. On conflict nothing is resolved here: the merge is aborted.
import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, readFileSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SYNC = path.join(ROOT, 'skills/tickets-implement/scripts/sync-main.sh')

/** An origin with main, and a clone on `branch` cut from it; `main` can then move ahead. */
function setup(branch) {
  const base = mkdtempSync(path.join(tmpdir(), 'cyi-sync-'))
  const origin = path.join(base, 'origin.git')
  const seed = path.join(base, 'seed')
  const work = path.join(base, 'work')
  const run = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], {encoding: 'utf8', stdio: 'pipe'})
  execFileSync('git', ['init', '--quiet', '--bare', '--initial-branch', 'main', origin])
  execFileSync('git', ['clone', '--quiet', origin, seed], {stdio: 'pipe'})
  for (const dir of [seed]) {
    run(dir, 'config', 'user.email', 'test@example.invalid')
    run(dir, 'config', 'user.name', 'Test')
  }
  writeFileSync(path.join(seed, 'a.txt'), 'one\n')
  run(seed, 'add', '-A'); run(seed, 'commit', '--quiet', '-m', 'base'); run(seed, 'push', '--quiet', 'origin', 'main')
  execFileSync('git', ['clone', '--quiet', origin, work], {stdio: 'pipe'})
  run(work, 'config', 'user.email', 'test@example.invalid')
  run(work, 'config', 'user.name', 'Test')
  run(work, 'checkout', '--quiet', '-b', branch)
  /** Commit `content` to `file` on main in the seed and push it: main moves ahead of the ticket. */
  const advanceMain = (file, content) => {
    writeFileSync(path.join(seed, file), content)
    run(seed, 'add', '-A'); run(seed, 'commit', '--quiet', '-m', `main ${file}`); run(seed, 'push', '--quiet', 'origin', 'main')
  }
  const commitTicket = (file, content) => {
    writeFileSync(path.join(work, file), content)
    run(work, 'add', '-A'); run(work, 'commit', '--quiet', '-m', `ticket ${file}`)
  }
  return {work, git: (...args) => run(work, ...args), advanceMain, commitTicket}
}

function sync(cwd) {
  try {
    const stdout = execFileSync('bash', [SYNC, '--cwd', cwd], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']})
    return {status: 0, stdout, stderr: ''}
  } catch (error) {
    return {status: error.status, stdout: error.stdout ?? '', stderr: error.stderr ?? ''}
  }
}

test('merges origin/main into a ticket branch that fell behind', () => {
  const {work, git, advanceMain, commitTicket} = setup('ticket/LAB-154')
  commitTicket('b.txt', 'ticket work\n')
  advanceMain('c.txt', 'released meanwhile\n')
  const result = sync(work)
  assert.equal(result.status, 0, result.stderr)
  assert.equal(JSON.parse(result.stdout).merged, true)
  assert.equal(readFileSync(path.join(work, 'c.txt'), 'utf8'), 'released meanwhile\n')
  // The ancestry is real: origin/main is now inside the ticket branch.
  git('merge-base', '--is-ancestor', 'origin/main', 'HEAD')
  assert.equal(git('rev-parse', '--abbrev-ref', 'HEAD').trim(), 'ticket/LAB-154')
})

test('does nothing when the branch already contains origin/main', () => {
  const {work, git, commitTicket} = setup('ticket/LAB-155')
  commitTicket('b.txt', 'ticket work\n')
  const before = git('rev-parse', 'HEAD').trim()
  const result = sync(work)
  assert.equal(result.status, 0, result.stderr)
  assert.equal(JSON.parse(result.stdout).merged, false)
  assert.equal(git('rev-parse', 'HEAD').trim(), before)
})

test('aborts on conflict, leaves the branch untouched and exits 3 naming the files', () => {
  const {work, git, advanceMain, commitTicket} = setup('ticket/LAB-156')
  commitTicket('a.txt', 'ticket version\n')
  advanceMain('a.txt', 'main version\n')
  const before = git('rev-parse', 'HEAD').trim()
  const result = sync(work)
  assert.equal(result.status, 3)
  assert.match(result.stdout, /"conflicts":\["a\.txt"\]/)
  assert.equal(git('rev-parse', 'HEAD').trim(), before)
  assert.equal(git('status', '--porcelain').trim(), '')
})

test('refuses a branch that is not ticket/<code>', () => {
  const {work} = setup('main-copy')
  const result = sync(work)
  assert.equal(result.status, 2)
})

test('refuses uncommitted changes, so no local work is mixed into the merge', () => {
  const {work, commitTicket} = setup('ticket/LAB-157')
  commitTicket('b.txt', 'ticket work\n')
  writeFileSync(path.join(work, 'b.txt'), 'not committed\n')
  const result = sync(work)
  assert.equal(result.status, 2)
  assert.equal(readFileSync(path.join(work, 'b.txt'), 'utf8'), 'not committed\n')
})

// CYAU-255 — sibling security tickets on one repository: main released 0.7.5 right under [Unreleased] while
// the ticket added its entry there. Nothing was removed on either side, so both are kept: the ticket's
// unreleased entry first, then the new version section (NEGO-41, ALEX-79).
const CHANGELOG = (top) => `# Changelog\n\n## [Unreleased]\n\n${top}## [0.7.4] - 2026-09-27\n\n- old entry\n`

test('CYAU-255: a CHANGELOG where both sides only added at the top merges, unreleased entry first', () => {
  const {work, git, advanceMain, commitTicket} = setup('ticket/NEGO-41')
  advanceMain('CHANGELOG.md', CHANGELOG(''))
  git('fetch', '--quiet', 'origin', 'main'); git('merge', '--quiet', 'origin/main')
  commitTicket('CHANGELOG.md', CHANGELOG('### Security\n\n- ticket entry\n\n'))
  advanceMain('CHANGELOG.md', CHANGELOG('## [0.7.5] - 2026-10-09\n\n- released by a sibling\n\n'))
  const result = sync(work)
  assert.equal(result.status, 0, result.stderr + result.stdout)
  assert.equal(JSON.parse(result.stdout).merged, true)
  assert.equal(
    readFileSync(path.join(work, 'CHANGELOG.md'), 'utf8'),
    CHANGELOG('### Security\n\n- ticket entry\n\n## [0.7.5] - 2026-10-09\n\n- released by a sibling\n\n'),
  )
  git('merge-base', '--is-ancestor', 'origin/main', 'HEAD')
  assert.equal(git('status', '--porcelain').trim(), '')
})

test('CYAU-255: a CHANGELOG line rewritten on both sides still aborts', () => {
  const {work, git, advanceMain, commitTicket} = setup('ticket/NEGO-42')
  advanceMain('CHANGELOG.md', CHANGELOG('- shared\n\n'))
  git('fetch', '--quiet', 'origin', 'main'); git('merge', '--quiet', 'origin/main')
  commitTicket('CHANGELOG.md', CHANGELOG('- shared, ticket wording\n\n'))
  advanceMain('CHANGELOG.md', CHANGELOG('- shared, main wording\n\n'))
  const before = git('rev-parse', 'HEAD').trim()
  const result = sync(work)
  assert.equal(result.status, 3)
  assert.equal(git('rev-parse', 'HEAD').trim(), before)
  assert.equal(git('status', '--porcelain').trim(), '')
})
