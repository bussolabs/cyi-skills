// kb-supersede.test.mjs — the skill text is what the agent follows: the contract lives in it.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const skill = readFileSync(path.join(ROOT, 'skills/kb-supersede/SKILL.md'), 'utf8')

test('the skill searches all three knowledge stores', () => {
  assert.match(skill, /CLOSEYOURIT_KB_ROOT/)
  assert.match(skill, /cyi kb search/)
  assert.match(skill, /CLOSEYOURIT_MEMORY_ROOT/)
})

test('the skill sorts every hit into the three boxes', () => {
  for (const box of ['Da correggere', 'Storia', 'Dubbio']) assert.match(skill, new RegExp(`\\*\\*${box}\\*\\*`))
})

test('the skill writes the registry in the shared format', () => {
  assert.match(skill, /superseded\.md/)
  assert.match(skill, /\| Vecchio \| Nuovo \| Dal \| Vale per \| Termini \|/)
})

test('the skill has a read-only check mode', () => {
  assert.match(skill, /--check/)
})

test('the skill never pushes and never edits repository code', () => {
  assert.doesNotMatch(skill, /git\s+(-C\s+\S+\s+)?push/)
  assert.match(skill, /non si toccano/)
})
