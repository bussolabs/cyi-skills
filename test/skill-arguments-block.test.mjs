// skill-arguments-block.test.mjs — CYSK-34: the trusted dispatch lives in a block of its own.
//
// The host passes the session `/<plugin>:<skill> CODE\n\n# Piano approvato…\n# Numero di versione…`:
// all that text reaches the skill as `$ARGUMENTS` (verified with a test plugin). But the
// instructions presented it as «a ticket code» inside a bullet point, and in four runs out of four
// the model declared that the version number section «was not there» — while it sat in its
// prompt. What reads as a code is not searched like a document.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync, readdirSync, existsSync} from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const FLOW = ['tickets-triage', 'tickets-plan', 'tickets-implement', 'tickets-release-staging', 'tickets-release-production']

for (const skill of FLOW) {
  test(`${skill}: $ARGUMENTS stands alone inside the dispatch markers`, () => {
    const text = readFileSync(path.join(ROOT, `skills/${skill}/SKILL.md`), 'utf8')
    assert.match(text, /\n<<<DISPATCH\n\$ARGUMENTS\nDISPATCH>>>\n/, 'the <<<DISPATCH … DISPATCH>>> block with $ARGUMENTS alone is missing')
    assert.equal((text.match(/\$ARGUMENTS/g) ?? []).length, 1, '$ARGUMENTS must appear only once, in the block')
    assert.match(text, /first line is the ticket code/i, 'the instructions must say that the first line is the code')
  })
}
