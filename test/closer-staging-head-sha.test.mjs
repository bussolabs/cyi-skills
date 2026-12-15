// closer-staging-head-sha.test.mjs
//
// When you approve a ticket's work you look at a precise version of the code. From there to the release
// minutes or hours pass, and in that window the branch can move: a resumed session, a
// manual fix, a line corrected by the reviewer on the site. Nothing prevents it and nothing reports it,
// and all checks stay green — because nobody compares the merged code with the approved one.
//
// Here it is tested against the REAL script, with a fake `gh` in the PATH: what decides is the exit code
// and what really ends up on the main branch.
import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, mkdirSync, rmSync, writeFileSync, chmodSync} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const RELEASE = path.join(ROOT, 'skills/tickets-release-staging/scripts/release.sh')
const FAKE_SHA = '3f2a91c0d4e6b8079a1c5f3d2e7b4a6c8d0f1e29'

const tempDirs = []
test.after(() => tempDirs.forEach((d) => rmSync(d, {recursive: true, force: true})))

/** A real repository with its remote: bare + clone, a ticket branch with one commit on top. */
function scenario() {
  const base = mkdtempSync(path.join(os.tmpdir(), 'head-sha-'))
  tempDirs.push(base)
  const bare = path.join(base, 'origin.git')
  const dir = path.join(base, 'work')
  execFileSync('git', ['init', '-q', '--bare', bare])
  execFileSync('git', ['clone', '-q', bare, dir])
  const git = (...a) => execFileSync('git', ['-C', dir, ...a], {encoding: 'utf8'}).trim()
  git('config', 'user.email', 'test@test')
  git('config', 'user.name', 'Test')
  writeFileSync(path.join(dir, 'README.md'), 'base\n')
  git('add', '-A'); git('commit', '-q', '-m', 'base')
  git('push', '-q', 'origin', 'HEAD:refs/heads/main')
  git('checkout', '-q', '-b', 'ticket/ABC-1')
  writeFileSync(path.join(dir, 'lavoro.md'), 'the approved work\n')
  git('add', '-A'); git('commit', '-q', '-m', 'work')
  const approved = git('rev-parse', 'HEAD')
  git('push', '-q', 'origin', 'ticket/ABC-1')
  git('fetch', '-q', 'origin')
  return {dir, bare, approved, git}
}

/** Fake `gh`: `pr view` gives the desired tip, `pr checks` is green, `run list` is not needed. */
function withGh({tip, prJson}) {
  const bench = mkdtempSync(path.join(os.tmpdir(), 'head-sha-gh-'))
  tempDirs.push(bench)
  mkdirSync(path.join(bench, 'bin'), {recursive: true})
  // `gh pr view` is called TWICE with different fields: the gate asks for mergeable and the outcome
  // of the checks, the approved-code verification asks for the tip. A fake that answers only one
  // of the two fails the other, and the red looks like it belongs to the wrong piece.
  const GATE = JSON.stringify({mergeable: 'MERGEABLE', statusCheckRollup: [{conclusion: 'SUCCESS', status: 'COMPLETED'}]})
  const TIP = prJson ?? JSON.stringify({headRefOid: tip})
  const gh = path.join(bench, 'bin/gh')
  writeFileSync(gh, `#!/usr/bin/env bash
if [ "$1" = "pr" ] && [ "$2" = "view" ]; then
  case " $* " in
    *headRefOid*) printf '%s' ${JSON.stringify(TIP)}; exit ${prJson === '' ? 1 : 0} ;;
    *) printf '%s' ${JSON.stringify(GATE)}; exit 0 ;;
  esac
fi
if [ "$1" = "pr" ] && [ "$2" = "checks" ]; then echo "ci  pass  1s"; exit 0; fi
if [ "$1" = "run" ]; then printf '[]'; exit 0; fi
exit 0
`)
  chmodSync(gh, 0o755)
  const cyi = path.join(bench, 'bin/cyi')
  writeFileSync(cyi, '#!/usr/bin/env bash\nexit 0\n')
  chmodSync(cyi, 0o755)
  return path.join(bench, 'bin')
}

function run(s, bin, args) {
  try {
    const out = execFileSync('bash', [RELEASE, ...args], {
      encoding: 'utf8', env: {...process.env, PATH: `${bin}:${process.env.PATH}`},
    })
    return {exitCode: 0, text: out}
  } catch (e) {
    return {exitCode: e.status, text: `${e.stdout ?? ''}${e.stderr ?? ''}`}
  }
}

const ARGS = (s, extra = []) =>
  ['--ticket', 'ABC-1', '--branch', 'ticket/ABC-1', '--project', 'ABC', '--tag', 'v1.0.0-beta.1',
   '--cwd', s.dir, ...extra]

test('without --head-sha it does not start: it would not know what was approved', () => {
  const s = scenario()
  const r = run(s, withGh({tip: s.approved}), ARGS(s))
  assert.equal(r.exitCode, 2)
  assert.match(r.text, /manca --head-sha/)
})

// An abbreviation would resolve and pass: then the hash would stop being a proof of
// identity and go back to being «more or less that code».
test('an abbreviation is not a hash: it stops', () => {
  const s = scenario()
  const r = run(s, withGh({tip: s.approved}), ARGS(s, ['--head-sha', s.approved.slice(0, 12)]))
  assert.equal(r.exitCode, 2)
  assert.match(r.text, /40 caratteri/)
})

test('the branch is still where it was approved: it goes ahead', () => {
  const s = scenario()
  const r = run(s, withGh({tip: s.approved}), ARGS(s, ['--head-sha', s.approved]))
  assert.equal(r.exitCode, 0, r.text.slice(0, 800))
  assert.match(r.text, /ancora quello approvato/)
})

// The heart of the ticket.
test('the branch moved after approval: it does not merge, publish or write', () => {
  const s = scenario()
  const r = run(s, withGh({tip: FAKE_SHA}), ARGS(s, ['--head-sha', s.approved, '--execute']))

  assert.equal(r.exitCode, 3)
  assert.match(r.text, /cambiato dopo la tua approvazione/)
  assert.match(r.text, new RegExp(s.approved))
  assert.match(r.text, new RegExp(FAKE_SHA))
  // And it really touched nothing: the remote's main branch is where it was.
  const remoteMain = execFileSync('git', ['-C', s.bare, 'rev-parse', 'refs/heads/main'], {encoding: 'utf8'}).trim()
  const mainBefore = execFileSync('git', ['-C', s.dir, 'rev-parse', 'origin/main'], {encoding: 'utf8'}).trim()
  assert.equal(remoteMain, mainBefore)
  assert.equal(execFileSync('git', ['-C', s.bare, 'tag'], {encoding: 'utf8'}).trim(), '')
})

// The dry-run must stop like the execution: reading green in dry-run and then really failing is the worst
// way to find out.
test('the dry-run also stops if the code changed', () => {
  const s = scenario()
  const r = run(s, withGh({tip: FAKE_SHA}), ARGS(s, ['--head-sha', s.approved]))
  assert.equal(r.exitCode, 3)
})

// «I could not look» is not «it changed»: nobody is called, it is retried.
test('GitHub does not answer: retry, do not declare it changed', () => {
  const s = scenario()
  const r = run(s, withGh({tip: s.approved, prJson: ''}), ARGS(s, ['--head-sha', s.approved]))
  assert.equal(r.exitCode, 4)
  assert.match(r.text, /non e' un giudizio sul lavoro|Non e' un giudizio/i)
})

// GitHub is what counts, not the copy on disk: that one is never realigned and would always say yes.
test('the copy on disk does not count: what GitHub sees does', () => {
  const s = scenario()
  // The disk is still on the approved commit, but on the site the tip is another one.
  assert.equal(s.git('rev-parse', 'ticket/ABC-1'), s.approved)
  const r = run(s, withGh({tip: FAKE_SHA}), ARGS(s, ['--head-sha', s.approved]))
  assert.equal(r.exitCode, 3)
})

// The instructions are what the agent reads: if the command written there does not carry `--head-sha`, the
// procedure always stops at `exit 2` and nobody understands why — or, worse, someone removes the
// guard «to make it work».
test('the instructions pass the approved code, and say where to take it from', () => {
  const skill = execFileSync('cat', [path.join(ROOT, 'skills/tickets-release-staging/SKILL.md')], {encoding: 'utf8'})
  const commands = skill.split('\n').filter((l) => l.includes('scripts/release.sh --ticket'))
  assert.ok(commands.length >= 2, `expected the two commands (dry-run and execution), found ${commands.length}`)
  for (const c of commands) assert.match(c, /--head-sha/, `a command without --head-sha: ${c.trim()}`)
  // And where to take it from: «the commit» alone lets `git rev-parse` through, which always answers the
  // current tip — i.e. exactly what must not be looked at.
  assert.match(skill, /never from `git\s*\n?\s*rev-parse`/, 'SKILL.md does not say NOT to use rev-parse')
})

// The case that proves «the APPROVED COMMIT is merged, not the branch»: the copy on disk is further ahead
// — a resumed session that added a commit — while the site says the tip is still the approved
// one. Merging «the branch» would also bring in that commit, which nobody looked at.
test('the approved commit is merged, not what the branch has in addition', () => {
  const s = scenario()
  writeFileSync(path.join(s.dir, 'mai-guardato.md'), 'arrived later\n')
  s.git('add', '-A'); s.git('commit', '-q', '-m', 'stuff that arrived later')
  const beyond = s.git('rev-parse', 'HEAD')
  assert.notEqual(beyond, s.approved)

  // The site says the tip is still the approved one: the release must merge THAT.
  const r = run(s, withGh({tip: s.approved}), ARGS(s, ['--head-sha', s.approved, '--execute']))
  assert.equal(r.exitCode, 0, r.text.slice(0, 800))

  const remoteMain = execFileSync('git', ['-C', s.bare, 'rev-parse', 'refs/heads/main'], {encoding: 'utf8'}).trim()
  const content = execFileSync('git', ['-C', s.dir, 'ls-tree', '-r', '--name-only', remoteMain], {encoding: 'utf8'})
  assert.match(content, /lavoro\.md/, 'the approved work did not reach the main branch')
  assert.doesNotMatch(content, /mai-guardato\.md/, 'code nobody approved got in')
})

// The evidence diffed origin/main against the merge AFTER pushing it, so the two matched and
// «files changed vs base» came out empty on every real release.
test('the evidence lists the files the release carries relative to the base before the merge', () => {
  const s = scenario()
  const r = run(s, withGh({tip: s.approved}), ARGS(s, ['--head-sha', s.approved, '--execute']))
  assert.equal(r.exitCode, 0, r.text.slice(-1500))
  const evidence = r.text.slice(r.text.indexOf('files changed vs base:'))
  assert.match(evidence.split('checks on the released branch')[0], /lavoro\.md/)
})

// CYSK-49 — two tickets were given the same number: the first one used it, the second merged into
// main and then died on `git tag` («already exists»), with the code merged and no staging. The number
// cut is the first free one of the SAME version, never the other ticket's moved.
test('a number already used by another ticket: the next free one of the same version is cut', () => {
  const s = scenario()
  mkdirSync(path.join(s.dir, 'config'), {recursive: true})
  writeFileSync(path.join(s.dir, 'config/deploy.yml'), 'service: test\n')
  const other = s.git('rev-parse', 'origin/main')
  s.git('tag', 'v1.0.0-beta.1', other); s.git('push', '-q', 'origin', 'v1.0.0-beta.1')

  const r = run(s, withGh({tip: s.approved}), ARGS(s, ['--head-sha', s.approved, '--execute']))
  assert.equal(r.exitCode, 0, r.text.slice(-1500))
  assert.match(r.text, /^\s*tag:\s*v1\.0\.0-beta\.2\b/m)
  const tagged = (t) => execFileSync('git', ['-C', s.bare, 'rev-parse', `refs/tags/${t}^{commit}`], {encoding: 'utf8'}).trim()
  assert.equal(tagged('v1.0.0-beta.1'), other, 'it moved the other ticket\'s number')
  assert.equal(tagged('v1.0.0-beta.2'),
    execFileSync('git', ['-C', s.bare, 'rev-parse', 'refs/heads/main'], {encoding: 'utf8'}).trim())
})
