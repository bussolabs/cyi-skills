// LAB-154 — the retry copied main's files by hand because the skill said "never merge" and gave no way to
// bring main in. The skill must name sync-main.sh before implementing and forbid the hand copy.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const skill = readFileSync(new URL('../skills/tickets-implement/SKILL.md', import.meta.url), 'utf8').replace(/\s+/g, ' ')

test('autopilot SKILL.md syncs with main before implementing, through sync-main.sh', () => {
  const sync = skill.indexOf('scripts/sync-main.sh --cwd WORKTREE')
  const implement = skill.indexOf('1. **Implement**')
  assert.ok(sync > 0 && sync < implement, 'sync-main.sh must come before the Implement step')
})

test('autopilot SKILL.md forbids copying files or CHANGELOG sections from main by hand', () => {
  assert.match(skill, /Never copy files or released CHANGELOG sections from main by hand/)
})

test('autopilot SKILL.md still forbids merging into main', () => {
  assert.match(skill, /never merge into main/)
})
