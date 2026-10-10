// manifest-gate-release.test.mjs — CYSK-31.
//
// The stable tag is set by `closer-production/scripts/release.sh`, and before setting it it queries the
// commit: if it carries a CHANGELOG, the version entry is mandatory. It asked nothing about the package
// manifest, and for two releases the tag landed on a commit still declaring 0.9.0.
// A pushed tag cannot be taken back: publishing failed afterwards, on the comparison in `release.yml`, when
// the system had already said «released» and the machines were stuck on the old version.
//
// The question is therefore asked of the REPOSITORY, on the commit about to be tagged, and BEFORE the tag: identical
// in shape and timing to the one about the CHANGELOG.
import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PROD_LIB = path.join(ROOT, 'skills/tickets-release-production/scripts/lib.sh')
const STAGING_LIB = path.join(ROOT, 'skills/tickets-release-staging/scripts/lib.sh')
const PROD_RELEASE = path.join(ROOT, 'skills/tickets-release-production/scripts/release.sh')
const STAGING_RELEASE = path.join(ROOT, 'skills/tickets-release-staging/scripts/release.sh')

/** Is `jq` on this machine? With jq the reading goes through it; without, through the fallback. */
const WITH_JQ = (() => {
  try {
    execFileSync('bash', ['-c', 'command -v jq'], {stdio: 'pipe'})
    return true
  } catch {
    return false
  }
})()

const tempDirs = []
test.after(() => tempDirs.forEach((d) => rmSync(d, {recursive: true, force: true})))

/** This bundle's real manifest, with the version the test needs. */
const manifest = (version) => JSON.stringify({
  $schema: 'https://anthropic.com/claude-code/plugin.schema.json',
  name: 'closeyourit-skills',
  version,
  description: 'ticket flow skills',
  author: {name: 'Test', email: 'test@test'},
  skills: ['./skills/tickets-triage'],
}, null, 2) + '\n'

/** A real repository with one commit: the functions read the object database, not the working tree. */
function repoWith(manifestContent) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'cysk31-'))
  tempDirs.push(dir)
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], {encoding: 'utf8'})
  git('init', '-q', '.')
  git('config', 'user.email', 'test@test')
  git('config', 'user.name', 'Test')
  if (manifestContent !== null) {
    mkdirSync(path.join(dir, '.claude-plugin'), {recursive: true})
    writeFileSync(path.join(dir, '.claude-plugin/plugin.json'), manifestContent)
  }
  git('add', '-A')
  git('commit', '-q', '-m', 'base', '--allow-empty')
  return {dir, ref: git('rev-parse', 'HEAD').trim()}
}

/** Runs a library function and returns true/false, as the script would. */
function ask(fn, {dir, ref}, ...args) {
  return askLib(PROD_LIB, fn, {dir, ref}, ...args)
}

function askLib(lib, fn, {dir, ref}, ...args) {
  const command = `. ${JSON.stringify(lib)}; ${fn} ${[ref, ...args].map((a) => JSON.stringify(a)).join(' ')} ${JSON.stringify(dir)} && echo YES || echo NO`
  return execFileSync('bash', ['-c', command], {encoding: 'utf8'}).trim() === 'YES'
}

/** The version a library reads on a real commit (empty string = it could not read it). */
function versionRead(lib, {dir, ref}) {
  const command = `. ${JSON.stringify(lib)}; manifest_version ${JSON.stringify(ref)} ${JSON.stringify(dir)} || true`
  return execFileSync('bash', ['-c', command], {encoding: 'utf8'}).trim()
}

/** The fallback alone, queried directly: it is the path used where `jq` is not installed. */
function fallback(jsonText) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'cysk31-fb-'))
  tempDirs.push(dir)
  const file = path.join(dir, 'plugin.json')
  writeFileSync(file, jsonText)
  const command = `. ${JSON.stringify(PROD_LIB)}; manifest_version_fallback "$(cat ${JSON.stringify(file)})" || true`
  return execFileSync('bash', ['-c', command], {encoding: 'utf8'}).trim()
}

test('manifest_present answers about the commit: a repository without a manifest has none', () => {
  assert.equal(ask('manifest_present', repoWith(manifest('1.4.0'))), true)
  assert.equal(ask('manifest_present', repoWith(null)), false)
})

// The gate lives in both phases and must answer the same way: in staging, where the
// number can still be written in the worktree, and in production, where the tag is the last step.
test('staging and production give the same verdict on the same commit', () => {
  const aligned = repoWith(manifest('1.4.0'))
  const behind = repoWith(manifest('0.9.0'))
  for (const lib of [PROD_LIB, STAGING_LIB]) {
    assert.equal(askLib(lib, 'manifest_present', aligned), true)
    assert.equal(askLib(lib, 'manifest_matches', aligned, '1.4.0'), true)
    assert.equal(askLib(lib, 'manifest_matches', behind, '1.4.0'), false)
  }
})

test('a manifest aligned with the tag passes, one behind does not', () => {
  assert.equal(ask('manifest_matches', repoWith(manifest('1.4.0')), '1.4.0'), true)
  assert.equal(
    ask('manifest_matches', repoWith(manifest('0.9.0')), '1.4.0'), false,
    'this is exactly the CYSK-31 case: tag 1.4.0 on a commit still declaring 0.9.0',
  )
})

test('a manifest without a version does not pass: there is nothing to publish as the pin', () => {
  const withoutVersion = JSON.stringify({name: 'closeyourit-skills', skills: ['./skills/tickets-triage']}, null, 2) + '\n'
  assert.equal(ask('manifest_matches', repoWith(withoutVersion), '1.4.0'), false)
})

test('a version containing another as a prefix does not count as equal', () => {
  // `1.4.10` must not satisfy a request for `1.4.1`: it is the wrong comparison that always passes.
  assert.equal(ask('manifest_matches', repoWith(manifest('1.4.10')), '1.4.1'), false)
})

test('the version is read from the commit, not from the file in the working tree', () => {
  // The closer works from the ticket worktree, still on `ticket/<CODE>`: that file says nothing about
  // what is about to be tagged. It is the same reason the CHANGELOG gate reads from git.
  const repo = repoWith(manifest('1.4.0'))
  writeFileSync(path.join(repo.dir, '.claude-plugin/plugin.json'), manifest('9.9.9'))
  assert.equal(ask('manifest_matches', repo, '1.4.0'), true)
  assert.equal(ask('manifest_matches', repo, '9.9.9'), false)
})

// As for the CHANGELOG, the point is not WHAT is asked but WHEN: after the question comes the tag, and a
// pushed tag cannot be taken back. Moved below, the gate would leave all the tests above green.
test('the manifest gate sits BEFORE the tag', () => {
  const lines = readFileSync(PROD_RELEASE, 'utf8').split('\n')
  const gate = lines.findIndex((l) => /manifest_present\s+"\$TARGET"/.test(l))
  const tag = lines.findIndex((l) => /^run git -C "\$CWD" tag /.test(l))
  assert.ok(gate > 0, 'closer-production: the manifest gate is not there')
  assert.ok(tag > 0, 'closer-production: the tag line is gone: update this test')
  assert.ok(gate < tag, `closer-production: the gate (line ${gate + 1}) must precede the tag (line ${tag + 1})`)
})

// The fallback without `jq` — the path taken where `jq` is not installed. It must not guess:
// it may be unable to answer, never answer a version that is not the top-level one.
test('the fallback reads the top-level version of a formatted manifest', () => {
  assert.equal(fallback(manifest('1.4.0')), '1.4.0')
})

test('the fallback does not mistake a nested version for the package one', () => {
  const nested = JSON.stringify({
    name: 'closeyourit-skills',
    author: {name: 'Test', version: '9.9.9'},
    version: '1.4.0',
  }, null, 2) + '\n'
  assert.equal(
    fallback(nested), '1.4.0',
    'the `version` inside a nested object is not the package one: `jq -r .version` would never return it',
  )
})

test('on minified JSON the fallback does not answer, instead of answering at random', () => {
  const minified = JSON.stringify({name: 'closeyourit-skills', version: '1.4.0'})
  assert.equal(
    fallback(minified), '',
    'better to stop a sound release than publish one with the wrong version: the caller treats empty as «does not match»',
  )
})

test('a manifest that cannot be read does not pass as aligned', () => {
  assert.equal(ask('manifest_matches', repoWith('{ this is not json\n'), '1.4.0'), false)
})

test('where `jq` is available, the reading is its own and handles minified JSON too', {skip: !WITH_JQ}, () => {
  const repo = repoWith(JSON.stringify({name: 'closeyourit-skills', version: '1.4.0'}))
  assert.equal(versionRead(PROD_LIB, repo), '1.4.0')
  assert.equal(ask('manifest_matches', repo, '1.4.0'), true)
})

// CYSK-31, the part the first round got wrong: the version number reaches only the release phases,
// and the sealed commit is built by closer-staging carrying over from the worktree only the release
// files. While that list held only the CHANGELOG, the manifest lagged behind by
// construction and the production gate was unpassable — no phase could pass it any more.
test('the staging release also carries the manifest, not only the CHANGELOG', () => {
  const body = readFileSync(STAGING_RELEASE, 'utf8')
  const list = body.match(/^RELEASE_FILES=\((.*)\)$/m)
  assert.ok(list, 'closer-staging: the list of release files is gone: update this test')
  assert.match(list[1], /CHANGELOG\.md/)
  assert.match(
    list[1], /\.claude-plugin\/plugin\.json/,
    'without the manifest in the list the production gate cannot be satisfied by any phase',
  )
})

test('in staging the manifest gate sits after the fold and before pushes and tags', () => {
  const lines = readFileSync(STAGING_RELEASE, 'utf8').split('\n')
  const fold = lines.findIndex((l) => /MERGE="\$\(fold_release_files "\$MERGE"/.test(l))
  const gate = lines.findIndex((l) => /^\s*manifest_gate "\$MERGE"/.test(l))
  const push = lines.findIndex((l) => /run git -C "\$CWD" push origin "\$\{MERGE/.test(l))
  const tag = lines.findIndex((l) => /run git -C "\$CWD" tag "\$TAG"/.test(l))
  assert.ok(fold > 0 && gate > 0 && push > 0 && tag > 0, 'closer-staging: fold, gate, push or tag not found: update this test')
  assert.ok(fold < gate, 'the gate must look at the commit AFTER the fold, or it rejects a manifest the release is already carrying in')
  assert.ok(gate < push, `the gate (line ${gate + 1}) must precede the push to main (line ${push + 1})`)
  assert.ok(gate < tag, `the gate (line ${gate + 1}) must precede the tag (line ${tag + 1})`)
})
