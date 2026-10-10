// changelog-gate-release.test.mjs — CYSK-3.
//
// The changelog entry is asked of the REPOSITORY, on the commit about to be tagged, and BEFORE
// anything that cannot be undone. Before, the gate switched on the repository TYPE, and
// it was wrong in both directions: a service without a CHANGELOG never reached production for
// an entry nobody asked of it, and a site with a CHANGELOG was not queried at all — tag
// pushed, and a tag cannot be taken back, then the CI read the log, the entry was missing, and the system
// declared «released» with production stuck.
import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PROD_LIB = path.join(ROOT, 'skills/tickets-release-production/scripts/lib.sh')
const STAGING_LIB = path.join(ROOT, 'skills/tickets-release-staging/scripts/lib.sh')
const PROD_RELEASE = path.join(ROOT, 'skills/tickets-release-production/scripts/release.sh')
const STAGING_RELEASE = path.join(ROOT, 'skills/tickets-release-staging/scripts/release.sh')

const tempDirs = []
test.after(() => tempDirs.forEach((d) => rmSync(d, {recursive: true, force: true})))

/** A real repository with one commit: the functions read the object database, not the working tree. */
function repoWith(changelog) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'cysk3-'))
  tempDirs.push(dir)
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], {encoding: 'utf8'})
  git('init', '-q', '.')
  git('config', 'user.email', 'test@test')
  git('config', 'user.name', 'Test')
  if (changelog !== null) writeFileSync(path.join(dir, 'CHANGELOG.md'), changelog)
  else mkdirSync(path.join(dir, 'empty'), {recursive: true})
  git('add', '-A')
  git('commit', '-q', '-m', 'base', '--allow-empty')
  return {dir, ref: git('rev-parse', 'HEAD').trim()}
}

/** Runs a library function and returns true/false, as the script would. */
function ask(lib, fn, {dir, ref}, ...args) {
  const command = `. ${JSON.stringify(lib)}; ${fn} ${[ref, ...args].map((a) => JSON.stringify(a)).join(' ')} ${JSON.stringify(dir)} && echo YES || echo NO`
  return execFileSync('bash', ['-c', command], {encoding: 'utf8'}).trim() === 'YES'
}

const CANONICAL = '# Changelog\n\n## [1.4.0] - 2026-08-20\n\n- roba\n'
// The CI looks for `## [X.Y.Z]` with `grep -Fq`: a double space after `##` does NOT suit it. The old
// `^##[[:space:]]*\[` accepted it, so the gate said yes to a release that then stopped
// at the automatic check with the tag already pushed: the worst case, «released» with nothing in production.
const SHAPE_THE_CI_REJECTS = '# Changelog\n\n##   [1.4.0] - 2026-08-20\n\n- roba\n'
const UNRELEASED_FILLED = '# Changelog\n\n## [Unreleased]\n\n### Fixed\n\n- roba\n\n## [1.3.0]\n'
const UNRELEASED_EMPTY = '# Changelog\n\n## [Unreleased]\n\n## [1.3.0] - 2026-01-01\n\n- vecchia\n'

for (const [name, lib] of [['tickets-release-production', PROD_LIB], ['tickets-release-staging', STAGING_LIB]]) {
  test(`${name}: changelog_present answers about the commit, not about the repository type`, () => {
    assert.equal(ask(lib, 'changelog_present', repoWith(CANONICAL)), true)
    assert.equal(ask(lib, 'changelog_present', repoWith(null)), false, 'a repo without a CHANGELOG must not look like it has one')
  })

  test(`${name}: the shape searched is the CI's, not a looser one`, () => {
    assert.equal(ask(lib, 'changelog_has_version', repoWith(CANONICAL), '1.4.0'), true)
    assert.equal(
      ask(lib, 'changelog_has_version', repoWith(SHAPE_THE_CI_REJECTS), '1.4.0'), false,
      'the CI does not accept `##   [1.4.0]`: accepting it here means tagging and stopping afterwards',
    )
    // `## [1.4.10]` must not satisfy a request for `1.4.1`: it is the classic prefix that slips through.
    assert.equal(ask(lib, 'changelog_has_version', repoWith('## [1.4.10]\n'), '1.4.1'), false)
    assert.equal(ask(lib, 'changelog_has_version', repoWith(UNRELEASED_FILLED), '1.4.0'), false)
  })
}

// CYAU-232 — staging already receives its number, and production requires `## [X.Y.Z]` on the sealed
// commit it cannot change. A filled `## [Unreleased]` passed here and then stopped every production run.
test('closer-staging: staging requires the exact version heading, a filled Unreleased is not enough', () => {
  assert.equal(ask(STAGING_LIB, 'changelog_ready', repoWith(CANONICAL), '1.4.0'), true)
  assert.equal(
    ask(STAGING_LIB, 'changelog_ready', repoWith(UNRELEASED_FILLED), '1.4.0'), false,
    'production requires `## [1.4.0]` on the sealed commit and cannot add it: accepting Unreleased here stops production later',
  )
  assert.equal(ask(STAGING_LIB, 'changelog_ready', repoWith(UNRELEASED_EMPTY), '1.4.0'), false)
})

// The heart of the ticket is not WHAT is asked but WHEN: after the question comes the tag, and a pushed tag
// cannot be taken back. If someone moved the gate below the tag, the tests above would all stay
// green and the defect would come back whole.
test('the gate sits BEFORE everything that cannot be undone', () => {
  const prod = readFileSync(PROD_RELEASE, 'utf8').split('\n')
  const gateLine = prod.findIndex((l) => /changelog_present\s+"\$TARGET"/.test(l))
  const tag = prod.findIndex((l) => /^run git -C "\$CWD" tag /.test(l))
  assert.ok(gateLine > 0, 'closer-production: the changelog gate is gone')
  assert.ok(tag > 0, 'closer-production: the tag line is gone: update this test')
  assert.ok(gateLine < tag, `closer-production: the gate (line ${gateLine + 1}) must precede the tag (line ${tag + 1})`)

  const stag = readFileSync(STAGING_RELEASE, 'utf8').split('\n')
  const gate = stag.findIndex((l) => /changelog_gate "\$MERGE"/.test(l))
  const push = stag.findIndex((l) => /run git -C "\$CWD" push origin "\$\{MERGE/.test(l))
  // CYSK-4 put the tag creation inside an `if` (the tag is created only where a staging channel
  // exists), so the line is indented: look for the command, not the column it sits in.
  const tagS = stag.findIndex((l) => /run git -C "\$CWD" tag "\$TAG"/.test(l))
  assert.ok(gate > 0 && push > 0 && tagS > 0, 'closer-staging: gate, push or tag not found: update this test')
  assert.ok(gate < push, `closer-staging: the gate (line ${gate + 1}) must precede the push to main (line ${push + 1})`)
  assert.ok(gate < tagS, `closer-staging: the gate (line ${gate + 1}) must precede the tag (line ${tagS + 1})`)
})

// `echo` does not interpret `\n`: messages written on several lines came out squashed onto one with the
// `\n` printed literally — and they are exactly the ones that must say what is missing and how to write it.
test('error messages really come out on several lines', () => {
  for (const file of [PROD_RELEASE, STAGING_RELEASE]) {
    const body = readFileSync(file, 'utf8')
    assert.ok(
      /^die\(\) \{ printf '%b\\n'/m.test(body),
      `${path.relative(ROOT, file)}: die must use printf %b, not echo, or the \\n stay printed literally`,
    )
  }
})
