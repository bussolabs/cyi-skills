// commit-guard.test.mjs — commit.sh creates the commit the model cannot create, and only where it must.
//
// The model cannot run `git add`/`git commit` (guardrails), so this script is the only
// way the work becomes a commit: if it gets the branch wrong it writes where it must not, and if it stays
// silent on "nothing to commit" the delivery pushes an empty branch.
import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdirSync, mkdtempSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const COMMIT = path.join(ROOT, 'skills/tickets-implement/scripts/commit.sh')

/** A throwaway Git repo on the requested branch, with the message already written to a file. */
function repoOn(branch) {
  const dir = mkdtempSync(path.join(tmpdir(), 'cyi-commit-'))
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], {encoding: 'utf8', stdio: 'pipe'})
  git('init', '--quiet', '--initial-branch', branch)
  git('config', 'user.email', 'test@example.invalid')
  git('config', 'user.name', 'Test')
  git('commit', '--quiet', '--allow-empty', '--message', 'base')
  // As in the skills: the scratch files live in the worktree, under .closeyourit/session.
  const sessionDir = path.join(dir, '.closeyourit', 'session')
  mkdirSync(sessionDir, {recursive: true})
  const messageFile = path.join(sessionDir, 'commit-message.txt')
  writeFileSync(messageFile, 'ABC-132: cambia qualcosa\n')
  return {dir, git, sessionDir, messageFile}
}

function runCommit(dir, messageFile) {
  try {
    const stdout = execFileSync('bash', [COMMIT, '--cwd', dir, '--message-file', messageFile], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']})
    return {status: 0, stdout, stderr: ''}
  } catch (error) {
    return {status: error.status, stdout: error.stdout ?? '', stderr: error.stderr ?? ''}
  }
}

test('commits on the ticket branch', () => {
  const {dir, git, messageFile} = repoOn('ticket/ABC-132')
  writeFileSync(path.join(dir, 'file.txt'), 'contenuto\n')
  const result = runCommit(dir, messageFile)
  assert.equal(result.status, 0)
  const record = JSON.parse(result.stdout)
  assert.equal(record.committed, true)
  assert.equal(record.branch, 'ticket/ABC-132')
  assert.match(git('log', '-1', '--pretty=%s'), /ABC-132: cambia qualcosa/)
})

test('refuses a branch that is not the ticket\'s', () => {
  const {dir, messageFile} = repoOn('main')
  writeFileSync(path.join(dir, 'file.txt'), 'contenuto\n')
  const result = runCommit(dir, messageFile)
  assert.equal(result.status, 2)
  assert.match(result.stderr, /commit allowed only on ticket/)
})

test('without changes it fails instead of claiming success', () => {
  const {dir, messageFile} = repoOn('ticket/ABC-132')
  const result = runCommit(dir, messageFile)
  assert.equal(result.status, 2)
  assert.match(result.stderr, /nothing to commit/)
})

test('the session scratch files do not end up in the commit', () => {
  const {dir, git, sessionDir, messageFile} = repoOn('ticket/ABC-132')
  writeFileSync(path.join(dir, 'file.txt'), 'contenuto\n')
  writeFileSync(path.join(sessionDir, 'pr-body.md'), '## Riepilogo\n')
  assert.equal(runCommit(dir, messageFile).status, 0)
  const committed = git('show', '--name-only', '--pretty=format:', 'HEAD').trim().split('\n')
  assert.deepEqual(committed, ['file.txt'])
})

test('an empty message is an error, not a commit without a description', () => {
  const {dir} = repoOn('ticket/ABC-132')
  const empty = path.join(dir, 'empty.txt')
  writeFileSync(empty, '')
  writeFileSync(path.join(dir, 'file.txt'), 'contenuto\n')
  const result = runCommit(dir, empty)
  assert.equal(result.status, 2)
  assert.match(result.stderr, /missing or empty --message-file/)
})

/** Mounts /dev/null over an empty regular file, as the sandbox does. Needs passwordless sudo. */
function stubWithNull(target) {
  writeFileSync(target, '')
  execFileSync('sudo', ['-n', 'mount', '--bind', '/dev/null', target], {stdio: 'ignore'})
}

function unmount(target) {
  execFileSync('sudo', ['-n', 'umount', target], {stdio: 'ignore'})
}

function canBindMount() {
  if (process.platform !== 'linux') return false
  const probe = path.join(mkdtempSync(path.join(tmpdir(), 'cyi-stub-')), 'probe')
  try { stubWithNull(probe); unmount(probe); return true } catch { return false }
}

// On Linux the Claude Code sandbox mounts /dev/null over the paths it denies, inside the worktree.
// The directory listing still says "regular file", the file itself says "character device", and
// `git add -A` aborts ("can only add regular files"): the work never becomes a commit. A bind mount
// needs root, so the test runs only where sudo is free.
test('skips the sandbox stubs: /dev/null mounted over untracked files', {skip: !canBindMount() && 'needs Linux and passwordless sudo'}, (t) => {
  const {dir, git, messageFile} = repoOn('ticket/ABC-132')
  writeFileSync(path.join(dir, 'file.txt'), 'contenuto\n')
  mkdirSync(path.join(dir, '.claude'))
  const stubs = [path.join(dir, '.bashrc'), path.join(dir, '.claude', 'settings.json')]
  for (const stub of stubs) {
    stubWithNull(stub)
    t.after(() => unmount(stub))
  }
  const result = runCommit(dir, messageFile)
  assert.equal(result.status, 0, result.stderr)
  const committed = git('show', '--name-only', '--pretty=format:', 'HEAD').trim().split('\n')
  assert.deepEqual(committed, ['file.txt'])
})

// GitHub refuses workflow files from the agent host's GitHub App (no `workflows` permission): the work
// was committed, then every push failed and the ticket blocked. Refusing at commit names the problem first.
test('refuses a change under .github/workflows and stages nothing', () => {
  const {dir, git, messageFile} = repoOn('ticket/ABC-132')
  mkdirSync(path.join(dir, '.github', 'workflows'), {recursive: true})
  writeFileSync(path.join(dir, '.github', 'workflows', 'ci.yml'), 'on: push\n')
  writeFileSync(path.join(dir, 'file.txt'), 'contenuto\n')
  const result = runCommit(dir, messageFile)
  assert.equal(result.status, 2)
  assert.match(result.stderr, /\.github\/workflows/)
  assert.equal(git('diff', '--cached', '--name-only'), '')
  assert.match(git('log', '-1', '--pretty=%s'), /base/)
})

// CYSK-49 — on some hosts the sandbox leaves its mount points as EMPTY REGULAR files when commit.sh
// runs (.bashrc, .claude/settings.json, .idea…): 25 of them reached a delivery commit. pnpm's store,
// created inside the worktree by the session, rode along too.
test('skips empty sandbox placeholders and the pnpm store, keeps a real empty file', () => {
  const {dir, git, messageFile} = repoOn('ticket/ABC-132')
  writeFileSync(path.join(dir, 'file.txt'), 'content\n')
  mkdirSync(path.join(dir, '.claude'))
  mkdirSync(path.join(dir, 'app'))
  mkdirSync(path.join(dir, '.pnpm-store', 'v11'), {recursive: true})
  for (const stub of ['.bashrc', '.gitconfig', '.idea', '.mcp.json', '.claude/settings.json', '.claude/agents']) {
    writeFileSync(path.join(dir, stub), '')
  }
  writeFileSync(path.join(dir, '.pnpm-store', 'v11', 'index.db'), 'sqlite')
  writeFileSync(path.join(dir, 'app', '.keep'), '')
  const result = runCommit(dir, messageFile)
  assert.equal(result.status, 0, result.stderr)
  const committed = git('show', '--name-only', '--pretty=format:', 'HEAD').trim().split('\n').sort()
  assert.deepEqual(committed, ['app/.keep', 'file.txt'])
})

// Seen on AAC-58: a project that lists `.closeyourit/session/` in its .gitignore — a sensible line — made every
// commit fail: git refuses an exclude pathspec that names an ignored path («paths are ignored»).
test('commits also where the project ignores the session folder', () => {
  const {dir, git, messageFile} = repoOn('ticket/ABC-132')
  writeFileSync(path.join(dir, '.gitignore'), '.closeyourit/session/\n.pnpm-store/\n')
  writeFileSync(path.join(dir, 'file.txt'), 'content\n')
  const result = runCommit(dir, messageFile)
  assert.equal(result.status, 0, result.stderr)
  const files = git('show', '--name-only', '--pretty=format:', 'HEAD')
  assert.match(files, /file\.txt/)
  assert.doesNotMatch(files, /commit-message\.txt/)
})
