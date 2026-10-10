// clarification-contract.test.mjs — CYSK-33.
//
// The clarification gate decides whether a machine can work a ticket or must wait for a
// person. Its rules were copied by hand from the automator («IDENTICAL regexes», says the script's
// comment) and tested on examples invented in here. A hand copy diverges silently: the
// automator's copy discards a state the contract does not allow and retries later, this one
// took it at face value and said «workable» — i.e. it sent a machine onto a ticket that was
// waiting for a reply.
//
// From here on the tests NO LONGER invent the examples: they use the official fixtures of the
// `agent-clarification/v1` contract, vendored in `test/contracts/` (bytes identical to the canonical ones, pinned by the
// LOCK). If the contract changes shape or states, this file turns red.
import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, writeFileSync, chmodSync, rmSync, readFileSync} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const GATE = path.join(ROOT, 'skills/tickets-triage/scripts/clarification-state.mjs')
const CONTRACT = path.join(ROOT, 'test/contracts/agent-clarification/v1')

const read = (relative) => JSON.parse(readFileSync(path.join(CONTRACT, relative), 'utf8'))

const SCHEMA = read('schema.json')
const MANIFEST = read('manifest.json')
const CONTRACT_STATES = SCHEMA.$defs.clarification_state.properties.state.enum

/** A fake `cyi` in a throwaway PATH: what the command answers is decided by the test. */
function withCyi(body) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'cyi-fake-'))
  const fake = path.join(dir, 'cyi')
  writeFileSync(fake, `#!/bin/sh\n${body}\n`)
  chmodSync(fake, 0o755)
  return dir
}

/** The fake `cyi` answers with this payload, exactly as the clarifications endpoint would. */
function withResponse(payload) {
  return withCyi(`cat <<'RESPONSE'\n${JSON.stringify(payload)}\nRESPONSE`)
}

function run(cyiDir, args, stdin = '') {
  const output = execFileSync('node', [GATE, ...args], {
    encoding: 'utf8',
    input: stdin,
    env: {...process.env, PATH: `${cyiDir}:${process.env.PATH}`},
  })
  return JSON.parse(output)
}

/** Runs the requested mode on the state the system answers, and cleans up the fake `cyi`. */
function withSystemState(payload, args) {
  const dir = withResponse(payload)
  try {
    return run(dir, args)
  } finally {
    rmSync(dir, {recursive: true, force: true})
  }
}

const fixture = (relative) => read(relative)
const name = (relative) => path.basename(relative, '.json')

const VALID = MANIFEST.fixtures.filter((f) => f.valid)
const INVALID = MANIFEST.fixtures.filter((f) => !f.valid)

// The contract's nine fixtures are the official material: if the canonical one adds one, this
// test sees it vanish from the count and asks to state what is expected of it.
test('the contract carries the expected fixtures, four valid and five not', () => {
  assert.equal(MANIFEST.fixtures.length, 9)
  assert.equal(VALID.length, 4)
  assert.equal(INVALID.length, 5)
})

// ── The four valid shapes ────────────────────────────────────────────────────────────────────────
//
// What the gate must do in front of each one. The table is written by fixture name and not
// derived from the state, otherwise it would rewrite the gate instead of verifying it.
const EXPECTED_ACTION = {
  ready_no_rounds: {action: 'proceed', workable: true},
  waiting_first_round: {action: 'wait', workable: false},
  ready_after_reply: {action: 'resume', workable: true},
  escalated: {action: 'escalate', workable: false},
}

for (const entry of VALID) {
  const data = fixture(entry.path)
  const expected = EXPECTED_ACTION[name(entry.path)]

  test(`${name(entry.path)}: the state read is the one the contract describes`, () => {
    assert.ok(expected, `valid fixture without a declared expected action: ${entry.path}`)
    const result = withSystemState({data}, ['state', '--ticket', 'CYSK-33', '--project', 'CYSK'])

    // The expected values come from the fixture, not from this file: the contract says what is inside.
    assert.equal(result.state, data.state)
    assert.equal(result.cycles, data.cycles)
    assert.equal(result.hasReply, data.has_reply)
    assert.equal(result.source, 'system')
  })

  test(`${name(entry.path)}: the gate decides ${expected?.action ?? '—'}`, () => {
    const result = withSystemState({data}, [
      'decide', '--ticket', 'CYSK-33', '--project', 'CYSK', '--needs-decision', 'false',
    ])

    assert.equal(result.decision.action, expected.action)
    assert.equal(result.decision.workable, expected.workable)
  })
}

// ── The five shapes the contract rejects ─────────────────────────────────────────────────────────
//
// None of these is an answer: they are broken answers. There is one rule and it applies to all —
// no guessing and no declaring «all fine». `unknown_state` is the one the
// gate took at face value: `state: "blocked"` is not among the contract states, was
// recognized by no branch, and ended up on `proceed` — a green light on a ticket on hold.
for (const entry of INVALID) {
  test(`${name(entry.path)}: an answer the contract rejects is never a green light`, () => {
    const result = withSystemState({data: fixture(entry.path)}, [
      'decide', '--ticket', 'CYSK-33', '--project', 'CYSK', '--needs-decision', 'false',
    ])

    assert.equal(result.decision.workable, false, `${entry.path}: declared workable on an invalid answer`)
    assert.ok(
      ['wait', 'escalate'].includes(result.decision.action),
      `${entry.path}: action "${result.decision.action}" on an invalid answer (expected: wait | escalate)`,
    )
  })
}

// ── The states are the contract's, not a copied list ─────────────────────────────────────────────

test('every contract state is recognized, and a state outside the contract is not', () => {
  for (const state of CONTRACT_STATES) {
    const result = withSystemState({data: {state, cycles: 0, has_reply: false, rounds: []}}, [
      'state', '--ticket', 'CYSK-33', '--project', 'CYSK',
    ])
    assert.equal(result.state, state, `the state "${state}" is in the contract but the gate does not recognize it`)
    assert.equal(result.source, 'system')
  }

  // An invented state must not become a state: it counts as «could not be read».
  const unknown = withSystemState({data: {state: 'quasi-pronto', cycles: 0, has_reply: false, rounds: []}}, [
    'state', '--ticket', 'CYSK-33', '--project', 'CYSK',
  ])
  assert.equal(unknown.state, 'unreadable')
  assert.equal(unknown.source, 'unreadable')
})

// ── The fields are the contract's too ────────────────────────────────────────────────────────────
//
// The state is not only `state`. The contract also demands `cycles` and `has_reply`, and the gate
// USES them: `cycles` counts the rounds already done — when it reaches the limit a person is called — and
// `has_reply` tells «resume» from «start». With only the enum guard a truncated answer
// like `{"state":"ready"}` passed: the two missing fields became `0` and `false`, i.e. values
// invented here, and the work restarted with the count reset — a ticket on its second round
// went back to the first, and escalation never came.
//
// The required fields are those the gate reads; not `rounds`, because nothing here ever looks
// inside it and requiring it would add a reason to block without giving anything in return.
const READ_FIELDS = ['state', 'cycles', 'has_reply']

test('the required fields are among those the contract requires', () => {
  const required = SCHEMA.$defs.clarification_state.required
  const outside = READ_FIELDS.filter((field) => !required.includes(field))
  assert.deepEqual(outside, [], `required fields the contract does not require: ${outside.join(', ')}`)
})

for (const missing of READ_FIELDS) {
  test(`an answer without "${missing}" is unreadable, so it is not a green light`, () => {
    const complete = {state: 'ready', cycles: 3, has_reply: true, rounds: []}
    delete complete[missing]

    const result = withSystemState({data: complete}, [
      'decide', '--ticket', 'CYSK-33', '--project', 'CYSK', '--needs-decision', 'false',
    ])

    assert.equal(result.status.state, 'unreadable')
    assert.equal(result.decision.action, 'wait')
    assert.equal(result.decision.workable, false)
  })
}

test('a cycle count the contract does not allow does not become zero', () => {
  // `cycles` is an integer >= 0 in the contract. "2", 2.5 and -1 are not: before, they all ended up as 0,
  // i.e. «no round done», which is the most dangerous value to invent.
  for (const cycles of ['2', 2.5, -1, null]) {
    const result = withSystemState({data: {state: 'waiting', cycles, has_reply: false, rounds: []}}, [
      'state', '--ticket', 'CYSK-33', '--project', 'CYSK',
    ])
    assert.equal(result.state, 'unreadable', `cycles ${JSON.stringify(cycles)} accepted as a valid count`)
  }
})

test('a reply already received is declared with a boolean, not with something else', () => {
  for (const hasReply of ['true', 1, null]) {
    const result = withSystemState({data: {state: 'ready', cycles: 1, has_reply: hasReply, rounds: []}}, [
      'state', '--ticket', 'CYSK-33', '--project', 'CYSK',
    ])
    assert.equal(result.state, 'unreadable', `has_reply ${JSON.stringify(hasReply)} accepted as a valid declaration`)
  }
})

// ── The marker is no longer a source ─────────────────────────────────────────────────────────────
//
// CYSK-36 closes step 2 of the transition described in the contract's README: the readers switch
// to the endpoint only. The marker stays written in there because the server still writes it
// (step 1), but for this gate it is no longer a state: reading it would mean guessing, and
// when the server stops writing it (step 3) the guess would always be the same — «no
// question, zero rounds» — i.e. a clarification requested forever without ever calling a person.
test('the marker documented by the contract no longer becomes a state', () => {
  const readme = readFileSync(path.join(CONTRACT, 'README.md'), 'utf8')
  const documented = [...readme.matchAll(/<!--\s*closeyourit-autopilot:[^>]*-->/g)].map((m) => m[0])
  assert.ok(documented.length > 0, 'the contract README no longer documents any marker: the test verifies nothing')

  for (const marker of documented) {
    // The README writes the cycle as `cycle=N`: N is any number, here 1.
    const body = `${marker.replace(/cycle=N/, 'cycle=1')} Quale ambiente?`
    // Missing command: the case where it used to fall back on the discussion, the last one left.
    const dir = withCyi(`echo 'command clarifications not found' >&2; exit 127`)
    try {
      const result = run(dir, ['decide', '--ticket', 'CYSK-33', '--project', 'CYSK', '--needs-decision', 'false'],
        JSON.stringify({data: [{id: 'c1', body}]}))

      assert.equal(result.status.source, 'unreadable', `the marker "${marker}" is still read as a state`)
      assert.equal(result.status.state, 'unreadable')
      assert.equal(result.decision.workable, false)
    } finally {
      rmSync(dir, {recursive: true, force: true})
    }
  }
})
