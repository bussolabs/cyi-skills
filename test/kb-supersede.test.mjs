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

test('projects still on the old choice and false positives have their own boxes', () => {
  for (const box of ['Da migrare', 'Nessuna modifica']) assert.match(skill, new RegExp(`\\*\\*${box}\\*\\*`))
})

test('the history note names what was replaced, once per entry', () => {
  assert.match(skill, /al posto di <vecchio> ora <nuovo>/)
  assert.match(skill, /per voce/)
})

test('a case-insensitive pass discovers the term variants first', () => {
  assert.match(skill, /grep -rnoi/)
})

test('the CloseYourIt search returns ids and covers pages in review', () => {
  assert.match(skill, /cyi kb search[^\n]*--json[^\n]*--status all/)
})

test('memories of projects kept out by the user instructions are never searched', () => {
  assert.match(skill, /tengono fuori/)
})

test('worktrees and archives are left out of the outside list', () => {
  assert.match(skill, /-worktrees/)
  assert.match(skill, /archiv/)
})

test('details of the new choice come from its official documentation', () => {
  assert.match(skill, /documentazione ufficiale/)
})

test('files with uncommitted user changes are skipped, not committed', () => {
  assert.match(skill, /git -C "\$CLOSEYOURIT_KB_ROOT" status --porcelain/)
})
