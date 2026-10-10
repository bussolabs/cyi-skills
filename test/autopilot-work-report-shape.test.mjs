// CYAU-245 — an agent wrote `work_report.tests[]` as `{name, status, reason}` and left out
// `changed_files`: the host rejected the result three times as unreadable. The instruction the
// agent reads first must name both shapes, not only the reference file.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const skill = readFileSync(new URL('../skills/tickets-implement/SKILL.md', import.meta.url), 'utf8').replace(/\s+/g, ' ')

test('autopilot SKILL.md gives the shape of work_report.tests[]', () => {
  assert.match(skill, /`work_report\.tests\[\]`: objects `\{"command", "status", "summary"\}`/)
})

test('autopilot SKILL.md requires work_report.changed_files', () => {
  assert.match(skill, /`work_report\.changed_files\[\]`: required/)
})
