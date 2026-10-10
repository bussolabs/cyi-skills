// skill-scripts.test.mjs — constraints on the scripts the skills run INSIDE the agent's sandbox.
//
// skill-commands.test.mjs covers the commands written in the markdown files; these do not go through there
// because they live in `scripts/*.sh`, which the hook sees as a `bash <path>` and does not inspect. The sandbox,
// however, constrains them all right: the only writable directory is the ticket worktree.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync, readdirSync, statSync} from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SKILLS_DIR = path.join(ROOT, 'skills')

// This repo also holds skills that were never part of the ticket flow; these guardrails cover the flow skills only.
const FLOW_SKILLS = new Set(['tickets-triage', 'tickets-plan', 'tickets-implement', 'tickets-release-staging', 'tickets-release-production', 'code-deadcode-find', 'shared'])

/** Every `.sh` file under skills/, with its relative path. */
function shellScripts(dir = SKILLS_DIR, acc = []) {
  for (const entry of readdirSync(dir)) {
    if (dir === SKILLS_DIR && !FLOW_SKILLS.has(entry)) continue
    const full = path.join(dir, entry)
    if (statSync(full).isDirectory()) shellScripts(full, acc)
    else if (entry.endsWith('.sh')) acc.push([path.relative(ROOT, full), readFileSync(full, 'utf8')])
  }
  return acc
}

// The worktree is disposable and its `.git/config` is the SHARED repository's, which lives outside the
// worktree: under the sandbox it is read-only. `git push -u` still tries to write the upstream there, fails with
// «could not lock config file … File exists» (misleading: the lock does not exist) and exits non-zero AFTER
// really pushing — so `deliver.sh` threw away a delivery whose branch was already published.
test('no script pushes with --set-upstream: in the sandbox it fails a successful delivery', () => {
  const offenders = shellScripts()
    .filter(([, body]) => /git[^\n]*\bpush\b[^\n]*(?:--set-upstream|\s-u\b)/.test(body))
    .map(([file]) => file)
  assert.deepEqual(offenders, [], `use \`git push <remote> <branch>\` without -u in: ${offenders.join(', ')}`)
})

// Same family as the constraint above, one step further. The sandbox mounts read-only every path
// NAMED `config`: the rule is meant for `.git/config` and `.gitconfig`, but it matches by name, so in
// a Rails repo it also catches the application's `config/`. A `git checkout` then updates every
// file EXCEPT those under `config/`, exits non-zero halfway and leaves the worktree on a
// detached HEAD with a tree that matches no branch — unrecoverable from inside the sandbox.
// The release merge is built with plumbing (`merge-tree` + `commit-tree`), which writes only
// into the object database: no working tree file is touched, no bind can interfere.
test('no script changes the working tree with checkout/switch/reset: the sandbox leaves it halfway', () => {
  const offenders = shellScripts()
    .filter(([, body]) =>
      body
        .split('\n')
        .filter((line) => !/^\s*#/.test(line))
        .some((line) => /\bgit\b[^\n]*\b(checkout|switch|reset)\b/.test(line)))
    .map(([file]) => file)
  assert.deepEqual(offenders, [], `build the commit with merge-tree/commit-tree instead of checkout in: ${offenders.join(', ')}`)
})

// CYSK-2 — a ticket's status is written by ONE place only: the server, when it registers the delivery.
// While the procedure also moved it, there were two owners for the same field — and when the
// final report was discarded the ticket already showed «Da revisionare» with nothing to
// review. A ban on moving the status from automatic channels is about to land: a script that
// moved it would fail EVERY delivery at the last step, with the code already written and the PR already open.
//
// `(?!es)` is the heart of the rule, not a detail: the boundary is two letters. `tickets status`
// MOVES, `tickets statuses` is just the list to read, and a rule that caught that too
// would take away from the skills a read they need.
test('no script moves a ticket status: the server writes it on delivery', () => {
  const offenders = shellScripts()
    .filter(([, body]) =>
      body
        .split('\n')
        .filter((line) => !/^\s*#/.test(line))
        .some((line) => /\btickets\s+status\b(?!es)/.test(line)))
    .map(([file]) => file)
  assert.deepEqual(offenders, [], `the server writes the status when it registers the delivery, not: ${offenders.join(', ')}`)
})

// The three rules above are all of the form «none of the scripts does X»: on an empty list they
// all pass, and they would also pass the day `shellScripts()` stopped finding the files
// (a rename of `skills/`, a layout change). A green that inspected nothing is worse
// than a red. The count used to live in release.yml, hence outside whoever runs the tests.
test('the list of inspected scripts is not empty: a rule on zero files always passes', () => {
  const scripts = shellScripts()
  assert.ok(scripts.length > 0, `no .sh script found under ${SKILLS_DIR}: the rules above are verifying nothing`)
  assert.ok(
    scripts.some(([file]) => file.endsWith('skills/tickets-implement/scripts/deliver.sh')),
    `deliver.sh is not among the inspected scripts: ${scripts.map(([f]) => f).join(', ')}`,
  )
})

// CYAU-181 — the proposal stays draft until the Automator has attested CI + cross-review on the same SHA.
// This static rule covers both the creation and the recovery of a PR that a previous session
// left ready: reusing it without `--undo` would bypass the new fail-closed sequence.
test('autopilot creates the PR as draft and returns a reused open PR to draft', () => {
  const deliver = shellScripts().find(([file]) => file.endsWith('skills/tickets-implement/scripts/deliver.sh'))?.[1]
  assert.ok(deliver, 'deliver.sh not found')
  assert.match(deliver, /gh pr create[^\n]*--draft/)
  assert.match(deliver, /gh pr ready[^\n]*--undo/)
  assert.match(deliver, /gh pr view[^\n]*isDraft/)
})
