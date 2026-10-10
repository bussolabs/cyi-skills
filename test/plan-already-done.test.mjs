// plan-already-done.test.mjs — CYRA-675.
//
// The «check whether it is already done» step is the only thing in the whole system that closes a ticket
// without anyone approving. It lives in a text file, and a text file gets rewritten: a rewrite that
// loses the threshold keeps the power to close and removes the conditions for exercising it.
//
// This does not test the quality of a judgement — that cannot be verified by a test. It tests that
// the skill keeps SAYING the four things without which that power cannot be defended: that all of it
// is needed (not half), that the main branch counts (not an open proposal), that every claim
// carries a file, and that when in doubt, you plan.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SKILL = readFileSync(path.join(ROOT, 'skills/tickets-plan/SKILL.md'), 'utf8')
const QUALITY = readFileSync(path.join(ROOT, 'skills/tickets-plan/references/plan-quality.md'), 'utf8')

test('the plan skill looks for already-done work before planning', () => {
  assert.match(SKILL, /already-done/, 'the contract state is not named')
  assert.match(SKILL, /already_done\.sources/, 'the evidence is not requested')
  // The step comes BEFORE writing the plan: afterwards it would be work already spent.
  assert.ok(
    SKILL.indexOf('already-done') < SKILL.indexOf('Write the decision packet'),
    'the check must come before drafting the plan',
  )
})

test('the new state demands the contract version', () => {
  assert.match(SKILL, /contract_version` is not optional for `already-done`/)
})

test('the threshold for closing a ticket stays written', () => {
  assert.match(QUALITY, /closes a ticket by itself/i, 'it does not say that it closes a ticket by itself')
  assert.match(QUALITY, /All of it, or none of it/i, 'the all-or-nothing rule is missing')
  assert.match(QUALITY, /main branch/i, 'it does not tell the main branch from an open proposal')
  assert.match(QUALITY, /One source per claim/i, 'it does not demand one piece of evidence per claim')
  assert.match(QUALITY, /When in doubt, plan/i, 'the rule for doubt is missing')
})

test('the contract example is complete and valid', () => {
  const block = QUALITY.split('## Already done')[1].split('```json')[1].split('```')[0]
  const example = JSON.parse(block)
  assert.equal(example.contract_version, 2)
  assert.equal(example.state, 'already-done')
  assert.ok(example.already_done.summary.trim().length > 0)
  assert.ok(example.already_done.sources.length >= 1)
  for (const source of example.already_done.sources) {
    assert.ok(source.path.trim().length > 0, 'evidence without a path cannot be double-checked')
    assert.ok(source.reason.trim().length > 0, 'evidence without the reason says nothing')
  }
})
