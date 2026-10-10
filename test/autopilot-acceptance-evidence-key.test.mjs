// CYAU-233 — the plan names its criteria `"id": "DOD-1"`, the delivery names them `criterion_id`.
// An agent that only read the plan copied `id` three times in a row and the host rejected every
// delivery as unreadable. The instruction the agent reads first must name the key.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

test('autopilot SKILL.md names criterion_id for acceptance_evidence', () => {
  const skill = readFileSync(new URL('../skills/tickets-implement/SKILL.md', import.meta.url), 'utf8')
  assert.match(skill, /acceptance_evidence\[\]\.criterion_id/)
})
