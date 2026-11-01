// plan-mixed-parts-shape.test.mjs — CYSK-42.
//
// `mixed_parts` is either null or an OBJECT with frontend, backend and integration. The guide used to
// say only "name frontend, backend, and integration point" and showed the null case alone, so a plan
// touching two areas sometimes carried a sentence there. The reviewer reads content, not shape, and
// accepted it; the server then could not parse the plan and the ticket stopped after three attempts
// (LBRA-221, LBRA-222). This keeps the guide saying the shape and showing a filled example.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const QUALITY = readFileSync(path.join(ROOT, 'skills/tickets-plan/references/plan-quality.md'), 'utf8')

test('the guide says mixed_parts is an object, never a sentence', () => {
  assert.match(QUALITY, /`mixed_parts`[^\n]*object/i, 'the field description does not say object')
  assert.match(QUALITY, /never a (plain )?(string|sentence)/i, 'it does not forbid a string')
})

test('the guide shows a filled mixed_parts with the three keys', () => {
  const match = QUALITY.match(/"mixed_parts":\s*(\{[^}]*\})/)
  assert.ok(match, 'no non-null mixed_parts example')
  const parts = JSON.parse(match[1])
  for (const key of ['frontend', 'backend', 'integration']) {
    assert.equal(typeof parts[key], 'string', `the example lacks a string ${key}`)
  }
})
