// CYAU-236 — after a review rejected the delivery, the retry found its own open PR and declared the work
// already delivered, fixing nothing. The host now sends the findings under a fixed heading; the skill must
// tie that heading to "never already-delivered", or the findings arrive and are ignored.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const HEADING = 'Correzioni richieste dalla rilettura del tentativo precedente'

test('autopilot SKILL.md forbids already-delivered when rework findings are present', () => {
  const skill = readFileSync(new URL('../skills/tickets-implement/SKILL.md', import.meta.url), 'utf8')
  const at = skill.indexOf(HEADING)
  assert.ok(at > 0, 'the skill must name the host rework heading')
  assert.match(skill.slice(at - 200, at + 300), /already-delivered/)
})
