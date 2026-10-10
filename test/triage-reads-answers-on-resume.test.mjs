// CYAU-239 — after a clarification reply the gate says `resume`, but the triage skill never read
// the answers: it re-read the ticket, still found the open choice and asked the same question
// again, then escalated "without a useful reply" although every question had an answer.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const skill = readFileSync(new URL('../skills/tickets-triage/SKILL.md', import.meta.url), 'utf8')

test('triage SKILL.md reads the answered questions on resume', () => {
  assert.match(skill, /cyi tickets questions list [^\n]*--json/)
})

test('triage SKILL.md forbids re-asking an answered question', () => {
  assert.match(skill, /never\s+ask\s+again\s+a\s+question\s+that\s+already\s+has\s+an\s+answer/i)
})
