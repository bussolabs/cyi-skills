// closer-staging-gate.test.mjs — the gate that decides whether a change can go to staging.
//
// Like changelog-gate, this test RUNS the script instead of reading it: the defect closed here
// could not be seen by eye. The FAILED checks were counted and zero meant green — but zero is also
// the number of checks when none started, and when that project has no checks at all.
// «Nobody looked» became «everybody looked and it is fine»: a green light wired to a
// disconnected cable. Reading the line, it looked right.
//
// `gh` is replaced by a fake script put at the head of the PATH: what matters is how the gate
// interprets the answer, not how GitHub produces it.
import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, writeFileSync, mkdirSync, chmodSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const LIB = path.join(ROOT, 'skills/tickets-release-staging/scripts/lib.sh')

/**
 * Queries the gate with a `gh` answer of our choosing.
 *
 * @param answer    what `gh pr view` prints. `null` = gh silent (or missing/erroring).
 * @param workflow  whether the fake repository has a workflow running on proposals.
 */
function gate(answer, {workflow = true} = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'staging-gate-'))
  const bin = path.join(dir, 'bin')
  mkdirSync(bin, {recursive: true})

  const gh = path.join(bin, 'gh')
  writeFileSync(gh, answer === null
    ? '#!/bin/sh\nexit 1\n'
    : `#!/bin/sh\ncat <<'PAYLOAD'\n${answer}\nPAYLOAD\n`)
  chmodSync(gh, 0o755)

  if (workflow) {
    mkdirSync(path.join(dir, '.github/workflows'), {recursive: true})
    writeFileSync(path.join(dir, '.github/workflows/ci.yml'), 'on:\n  pull_request:\n    branches: [main]\n')
  }

  const script = `. ${JSON.stringify(LIB)}; pr_gate ticket/CYRA-1 ${JSON.stringify(dir)}`
  try {
    return execFileSync('bash', ['-c', script], {
      stdio: 'pipe', encoding: 'utf8', env: {...process.env, PATH: `${bin}:${process.env.PATH}`},
    }).trim()
  } finally {
    rmSync(dir, {recursive: true, force: true})
  }
}

const answer = (fields) => JSON.stringify({mergeable: 'MERGEABLE', statusCheckRollup: [], ...fields})

test('one successful check and none failed: green', () => {
  assert.equal(gate(answer({statusCheckRollup: [{conclusion: 'SUCCESS'}]})), 'green')
})

test('one failed check: red, even if some succeeded', () => {
  assert.equal(
    gate(answer({statusCheckRollup: [{conclusion: 'SUCCESS'}, {conclusion: 'FAILURE'}]})),
    'red',
  )
})

test('a check still running: red, not green ahead of time', () => {
  assert.equal(gate(answer({statusCheckRollup: [{status: 'IN_PROGRESS', conclusion: null}]})), 'red')
})

// THE DEFECT THIS TICKET CLOSES. With the old rule — «zero failed = green» — all skipped
// gave zero, hence green: a staging release declared checked without any check
// having looked at a single line of code.
test('all checks skipped is NOT green: nobody looked', () => {
  const result = gate(answer({statusCheckRollup: [{conclusion: 'SKIPPED'}, {conclusion: 'SKIPPED'}]}))
  assert.notEqual(result, 'green')
  assert.equal(result, 'unknown')
})

// The repository declares it has checks on proposals, but not even one shows up: it is not a
// verdict, it is the absence of an answer.
test('no check on a repository that has them: I do not know', () => {
  assert.equal(gate(answer({statusCheckRollup: []})), 'unknown')
})

// Projects without automatic checks exist, and blocking them would stop whole repositories. Release,
// but do not call it green.
test('no check on a repository that has none: unverified', () => {
  assert.equal(gate(answer({statusCheckRollup: []}), {workflow: false}), 'unverified')
})

// Before, this became a «no», and sound work ended up in the list of things waiting for
// a decision that did not exist: a thirty-second network hiccup.
test('a silent GitHub is not a no: it is an I do not know', () => {
  assert.equal(gate(null), 'unknown')
})

test('an unreadable answer is an I do not know, not a green', () => {
  assert.equal(gate('this is not json'), 'unknown')
})

test('a proposal that cannot be merged is red', () => {
  assert.equal(
    gate(answer({mergeable: 'CONFLICTING', statusCheckRollup: [{conclusion: 'SUCCESS'}]})),
    'red',
  )
})

// GitHub computes mergeability lazily: treating «still computing» as a no rejects
// sound work just because it was looked at too early.
test('mergeability still to be computed: I do not know, not red', () => {
  assert.equal(
    gate(answer({mergeable: 'UNKNOWN', statusCheckRollup: [{conclusion: 'SUCCESS'}]})),
    'unknown',
  )
})

// The shortcut this ticket removes: approving means «I want this work», not «the
// checks passed». With the old rule broken code went to staging because someone
// had clicked approve.
test('human approval no longer skips the gate', () => {
  const withApproval = answer({
    reviewDecision: 'APPROVED',
    statusCheckRollup: [{conclusion: 'FAILURE'}],
  })
  assert.equal(gate(withApproval), 'red')
})

// `pr_releasable` is what callers already use: it must stay true in the two cases where a release
// happens, and false in the other two.
test('release on green and on unverified, not on red nor on unknown', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'staging-gate-map-'))
  try {
    for (const [result, expected] of [['green', 0], ['unverified', 0], ['red', 1], ['unknown', 1]]) {
      const script = `. ${JSON.stringify(LIB)}\npr_gate() { printf '${result}\\n'; }\npr_releasable x`
      let status = 0
      try {
        execFileSync('bash', ['-c', script], {stdio: 'pipe'})
      } catch (error) {
        status = error.status
      }
      assert.equal(status, expected, `pr_releasable on ${result}`)
    }
  } finally {
    rmSync(dir, {recursive: true, force: true})
  }
})

// CYSK-34 — an ALREADY MERGED proposal has `mergeable: UNKNOWN` forever: GitHub does not recompute what
// is no longer there to merge. Treating it as «I do not know» stopped the release on retry exactly when
// the work was already in main: the gate was closed on a gate already passed.
test('an already merged proposal comes out as merged, not as I do not know', () => {
  assert.equal(
    gate(answer({state: 'MERGED', mergeable: 'UNKNOWN', statusCheckRollup: [{conclusion: 'SUCCESS'}]})),
    'merged',
  )
})

test('a proposal closed without being merged stays red', () => {
  assert.equal(gate(answer({state: 'CLOSED', mergeable: 'UNKNOWN', statusCheckRollup: []})), 'red')
})
