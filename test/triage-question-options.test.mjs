// CYRA-887 — triage speaks v2 so a question can carry proposed answers the approver picks with a
// click. The examples are what the agent copies: they must declare v2 and show one option question.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (relative) => readFileSync(path.join(ROOT, relative), 'utf8')
const jsonBlocks = (markdown) => [...markdown.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => JSON.parse(m[1]))
const codePoints = (value) => Array.from(value).length

const examples = [
  ...jsonBlocks(read('skills/tickets-triage/SKILL.md')),
  ...jsonBlocks(read('skills/tickets-triage/references/classification.md')),
].filter((block) => 'category' in block)

test('every triage example declares contract_version 2', () => {
  assert.ok(examples.length >= 3, `expected at least three triage examples, found ${examples.length}`)
  for (const example of examples) assert.equal(example.contract_version, 2, JSON.stringify(example))
})

test('the clarification example shows a question with proposed answers inside the contract limits', () => {
  const questions = examples.filter((e) => e.state === 'needs-clarification').flatMap((e) => e.questions)
  const withOptions = questions.filter((q) => typeof q === 'object')
  assert.ok(withOptions.length >= 1, 'no question with options: the agent will never propose answers')
  for (const question of withOptions) {
    assert.ok(codePoints(question.body) <= 180, question.body)
    assert.ok(question.options.length >= 2 && question.options.length <= 3, question.body)
    assert.ok(question.options.filter((option) => option.recommended === true).length <= 1, question.body)
    for (const option of question.options) assert.ok(codePoints(option.label) <= 80, option.label)
  }
})

test('the triage instructions explain when to propose answers', () => {
  const skill = read('skills/tickets-triage/SKILL.md')
  assert.match(skill, /at most one\s+`recommended`/i)
  assert.match(skill, /contract_version: 2/)
})
