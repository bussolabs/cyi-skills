// LAB-178 lab run — the agent declared `delivered` (and later `already-delivered`) without the
// `delivery` block. The host requires it on both outcomes and rejected each result as unreadable,
// so the ticket looped every two minutes. The key list the agent reads must name the block and
// say where its values come from.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

test('autopilot SKILL.md requires the delivery block on delivered and already-delivered', () => {
  const skill = readFileSync(new URL('../skills/tickets-implement/SKILL.md', import.meta.url), 'utf8').replace(/\s+/g, ' ')
  assert.match(skill, /`delivery` \(top level, on `delivered` and `already-delivered`\)/)
  assert.match(skill, /"cyiStatus": "in_review", "autoMerged": false/)
})
