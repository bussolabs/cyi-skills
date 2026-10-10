// skill-result-contract.test.mjs — no skill may end leaving prose in place of the result.
//
// CYAU-107, observed on minion-1 on 2026-07-30: the triage skill looked for an interactive tool to
// ask for a clarification, in headless mode it did not find one and instead of using the contract's
// way out it wrote its doubts in free text and stopped. `parseWorkflowResult` returns
// null, the delivery does not start (runner.ts:586), the attempt stays running forever: 20 attempts
// hanging, 0 completed, 0 comments, 0 plans.
//
// The fix arrived the same day with f9ad19f, but for triage only. The defect does not belong
// to a single skill: it is the headless session, the same for all five. Any phase that
// stops in prose hangs the attempt the same way, and for plan/autopilot/closer the cost is
// higher — there the work has already been done and is thrown away.
//
// Every skill must therefore say two things, verified here:
//   1. that in this session NO interactive tool exists and there is nobody to ask;
//   2. that prose in place of the result loses the work, and which contract state to use.
import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync, readFileSync, readdirSync} from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SKILLS_DIR = path.join(ROOT, 'skills')

// CYSK-33 — the states are NO LONGER copied here.
//
// They were written by hand, with a line on top saying where they came from: «source: closeyourit-rails
// contracts/agent-result/v1/schema.json». A cited source is not a read source. The contract
// meanwhile changed — `planner_result` gained the `blocked` exit, with reason and cause — and this
// file kept saying the opposite for months, green, explaining in a comment why that
// exit did not exist.
//
// Now the contract is vendored in `test/contracts/agent-result/v1` (bytes identical to the canonical one,
// pinned by `LOCK.json`, integrity verified in `contract-vendored.test.mjs`) and the states are
// read from there.
// The TWO live versions, and it matters that there are two: the phases do not all speak the same one.
// the closers emit v1; triage, plan and autopilot declare `contract_version: 2`, and `already-done`
// — the plan that stops because the work is already there (CYRA-675) — exists ONLY in v2. Deriving
// from v1 alone would have left that state out of the guardrail: present in the instructions, unknown
// to the tests, hence free to disappear without anything turning red.
const SCHEMAS = ['v1', 'v2'].map((version) =>
  JSON.parse(readFileSync(path.join(ROOT, `test/contracts/agent-result/${version}/schema.json`), 'utf8')),
)
const SCHEMA = SCHEMAS[0]

/** Which contract definition describes which skill's result. This is the only hand-written link. */
const RESULT_DEFINITION = {
  'tickets-triage': 'triage_result',
  'tickets-plan': 'planner_result',
  'tickets-implement': 'autopilot_result',
  'tickets-release-staging': 'closer_staging_result',
  'tickets-release-production': 'closer_production_result',
}

/**
 * The states the contract allows for a phase: the union of the live versions, read from the
 * schemas. The union and not only the declared version, because the server accepts both — a host
 * pinned to an old bundle still delivers in v1 while an updated one delivers in v2, and the
 * instructions must name every state that can come out of here.
 */
function allowedStates(skill) {
  const definition = RESULT_DEFINITION[skill]
  const states = [
    ...new Set(SCHEMAS.flatMap((schema) => schema.$defs?.[definition]?.properties?.state?.enum ?? [])),
  ]
  assert.ok(states.length > 0, `the contract does not declare the states of ${definition}`)
  return states
}

/**
 * The state with which a phase declares it cannot proceed, DERIVED from the allowed states: `blocked`
 * where the contract provides it, `needs-clarification` where the way out is a question to the customer
 * (triage). The rule lives here because the schema describes shapes, not which one is the way out: it is
 * the only piece of meaning the contract does not carry, and it changes only if the states change.
 */
function exitState(skill) {
  const allowed = allowedStates(skill)
  for (const candidate of ['blocked', 'needs-clarification']) {
    if (allowed.includes(candidate)) return candidate
  }
  assert.fail(`${skill}: no way out among the contract states (${allowed.join(' | ')})`)
}

const EXIT_STATE = Object.fromEntries(Object.keys(RESULT_DEFINITION).map((skill) => [skill, exitState(skill)]))

/** «There is nobody to ask»: the session is headless and no interactive tool exists. */
const NO_INTERACTIVE_TOOL = /no interactive question tool|nobody to ask|no human is watching/i

/** «Prose is not a way out»: ending in free text loses the work. */
const PROSE_IS_NOT_AN_EXIT = /prose in place of the result|free text is not|no state in which free text/i

// A folder under `skills/` is a skill only if it carries a SKILL.md: `skills/shared/` (CYAU-124)
// is a store of shared resources, not a skill, and without this filter the contract tried to
// read its nonexistent SKILL.md and died before verifying anything.
//
// The filter opens no hole: if a real skill lost its SKILL.md, it would drop out of this list and
// the comparison with EXIT_STATE below would turn red, because that name stays declared there.
// CYSK-28 — the INTERACTIVE skills of the `closeyourit-analysis` plugin (marketplace.json) are not
// steps of the ticket flow: no headless delivery, no result JSON, so the exit
// contract does not concern them. The list is explicit: a new analysis skill must be added here by hand,
// declaring that it does NOT produce a result — nobody ends up here by mistake.
//
// The other 16 skills of this plugin (tickets-manage, tickets-autopilot, product-*, kb-*, setup-*, ...)
// are excluded on purpose, by the `name in RESULT_DEFINITION` filter below: they are not steps of the
// automated flow and produce no result JSON.
const INTERACTIVE_ANALYSIS_SKILLS = new Set(['code-deadcode-find'])

const skills = readdirSync(SKILLS_DIR, {withFileTypes: true})
  .filter((entry) => entry.isDirectory() && existsSync(path.join(SKILLS_DIR, entry.name, 'SKILL.md')))
  .map((entry) => entry.name)
  .filter((name) => !INTERACTIVE_ANALYSIS_SKILLS.has(name) && name in RESULT_DEFINITION)
  .sort()

test('the contract covers every skill present in the repo', () => {
  // A new skill without an exit state declared here would pass the tests without being protected.
  assert.deepEqual(skills, Object.keys(EXIT_STATE).sort())
})

for (const skill of skills) {
  const markdown = readFileSync(path.join(SKILLS_DIR, skill, 'SKILL.md'), 'utf8')

  test(`${skill}: warns that no interactive tool exists`, () => {
    assert.match(
      markdown,
      NO_INTERACTIVE_TOOL,
      `skills/${skill}/SKILL.md does not warn that the session is headless: the agent will look for a tool ` +
        `to ask, will not find it, and will end in prose (CYAU-107).`,
    )
  })

  test(`${skill}: forbids prose in place of the result`, () => {
    assert.match(
      markdown,
      PROSE_IS_NOT_AN_EXIT,
      `skills/${skill}/SKILL.md does not say that ending in free text loses the work (CYAU-107).`,
    )
  })

  test(`${skill}: names the contract's exit state`, () => {
    assert.ok(
      markdown.includes(EXIT_STATE[skill]),
      `skills/${skill}/SKILL.md does not name the state "${EXIT_STATE[skill]}": without it, the agent does not know ` +
        `what to emit when it cannot proceed (CYAU-107).`,
    )
  })

  // CYSK-33 — a state the contract allows and the instructions do not name is a state
  // the agent will never emit: the machine writes what it has read. That is how plan's
  // `blocked` exit stayed on paper — in the contract for months, in no test.
  test(`${skill}: names every state the contract allows for its phase`, () => {
    const missing = allowedStates(skill).filter((state) => !markdown.includes(state))
    assert.deepEqual(
      missing,
      [],
      `skills/${skill}/SKILL.md does not name ${missing.join(', ')}: the contract allows them, ` +
        `but the agent cannot emit a state it has never read (CYSK-33).`,
    )
  })
}

// CYSK-1 bis — the field with which a skill says «I could not look» must be the one
// the server actually reads, with a value the contract allows.
//
// It was not. The skills said to emit `cause: "gate-unreadable"`: wrong field (the server
// reads `causa`) and wrong value (the contract allows only `needs_decision` and `unreachable`). The
// field was silently ignored, `causa` came out missing, and missing means «a person is needed» —
// i.e. exactly the opposite of what the skill meant. The work ended up in the human queue
// instead of retrying by itself, and nobody could notice it by reading an error.
//
// The boundary is made of two words: writing a different one is enough for the message to stop
// arriving, without anything turning red. That is why the guard lives here.
// CYSK-33 — this list also came from the contract and reached here from memory: now it is read, from
// both live versions (today they say the same thing; the day they diverge, a cause
// allowed only in the newer one must not look invented).
const ALLOWED_CAUSA = [
  ...new Set(SCHEMAS.flatMap((schema) => schema.$defs?.planner_result?.properties?.causa?.enum ?? [])),
]

test('when a skill declares a cause, it uses the field and values the server reads', () => {
  const offenders = []
  for (const skill of skills) {
    for (const file of ['SKILL.md', 'references/release.md']) {
      const filePath = path.join(SKILLS_DIR, skill, file)
      if (!existsSync(filePath)) continue
      const body = readFileSync(filePath, 'utf8')

      // `cause:` with the final e is read by nobody: the server does dig("result", "causa").
      for (const m of body.matchAll(/\bcause\s*:\s*"([^"]*)"/g)) {
        offenders.push(`${skill}/${file}: field "cause" (with the e) instead of "causa" — value "${m[1]}"`)
      }
      // `causa:` is there, but the value must be in the contract enum.
      for (const m of body.matchAll(/\bcausa\s*:\s*"([^"]*)"/g)) {
        if (!ALLOWED_CAUSA.includes(m[1])) {
          offenders.push(`${skill}/${file}: causa "${m[1]}" is not among ${ALLOWED_CAUSA.join(' | ')}`)
        }
      }
    }
  }
  assert.deepEqual(offenders, [], `a cause the server does not read counts as missing, and missing means «a person is needed»:\n  ${offenders.join('\n  ')}`)
})

// CYRA-603 — the red security findings box never appeared, and as it was it
// never would have: it read a field nobody filled. `security_findings` existed only
// inside the piece that reads it, and the word appeared in no line of the instructions the
// machine follows. The finding, when there was one, went back where it was before: a sentence amid
// two hundred and fifty words, inside a card nobody opens.
//
// Why the guard lives here and not elsewhere: the contract and zod say whether the field is WELL FORMED,
// but neither can say whether anyone writes it. That is decided by the instructions, and they are
// text: if they disappeared from SKILL.md tomorrow, every other test would stay green and the field would stay
// empty forever.
test('the autopilot skill asks to declare security findings, and to declare them even when there are none', () => {
  const skill = readFileSync(path.join(SKILLS_DIR, 'tickets-implement', 'SKILL.md'), 'utf8')
  assert.match(skill, /security_findings/, 'SKILL.md does not name security_findings: the machine has no way to know it exists')

  // The distinction that carries all the value: empty list != missing field. If the instructions do not
  // explain it, the agent omits the field when it finds nothing — which is the most frequent case — and
  // silence goes back to meaning two things.
  assert.match(
    skill, /"security_findings":\s*\[\]|\bempty list\b/i,
    'SKILL.md does not show the «found nothing» case: without it, the agent will omit the field exactly when the distinction matters',
  )
})

test('the autopilot result examples carry security_findings', () => {
  const flow = readFileSync(path.join(SKILLS_DIR, 'tickets-implement', 'references', 'autopilot-flow.md'), 'utf8')
  // The examples are what the agent copies. A schema described in words and an example that does not
  // contain it give a single result: the example.
  const blocks = [...flow.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => m[1])
  const results = blocks.filter((b) => /"state":\s*"(delivered|already-delivered)"/.test(b))
  assert.ok(results.length >= 2, `expected at least the delivered and already-delivered examples, found ${results.length}`)
  for (const b of results) {
    const state = b.match(/"state":\s*"([^"]+)"/)[1]
    assert.match(b, /"security_findings"/, `the ${state} example does not carry security_findings: it is what the agent copies`)
    JSON.parse(b.replace(/…/g, 'x'))
  }
})

// CYRA-606 — a release must say on which snapshot of code it was made. The examples are
// what the agent copies: if the field disappeared from there, every other test would stay green and the
// reports would go back to stating only the version number.
//
// And the blocked branch does NOT demand it, on purpose: a closer that stops has tagged nothing, and
// demanding a nonexistent hash would cost the only thing that matters there — the reason.
test('the closer examples carry the commit on the released branch, and do not demand it on the blocked one', () => {
  for (const skill of [ 'tickets-release-staging', 'tickets-release-production' ]) {
    const body = readFileSync(path.join(SKILLS_DIR, skill, 'SKILL.md'), 'utf8')

    const blocks = [...body.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => m[1])
    const released = blocks.filter((b) => /"state":\s*"(staging|production)-released"/.test(b))
    assert.ok(released.length >= 1, `${skill}: no example of a released state`)
    for (const b of released) {
      assert.match(b, /"commit"/, `${skill}: the release example does not carry commit, and it is what the agent copies`)
    }

    assert.match(
      body, /40 lowercase hex/i,
      `${skill}: the hash shape is not written — «the commit» alone lets the branch head through`,
    )
    assert.match(
      body, /blocked report needs no `commit`/i,
      `${skill}: the line saying a block must NOT carry the commit is missing: without it, the agent invents one and loses the reason`,
    )
  }
})
