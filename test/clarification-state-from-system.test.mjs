// clarification-state-from-system.test.mjs — CYRA-628, then CYSK-36.
//
// The SYSTEM knows the state of a clarification. Reading it from the discussion meant guessing it:
// it was enough for the system itself to write any line — «report updated to
// version 2» — for it to be mistaken for a reply and the ticket to restart without anyone
// having replied. Meanwhile the store kept saying «waiting»: two parts of the same
// product told different things about the same ticket, and the one that knew less decided.
//
// CYSK-36 closes the transition: the path that re-read the discussion no longer exists. It remained for
// machines with the old CLI, but that is exactly where it becomes dangerous — when the server stops
// writing the marker (step 3 of the contract README) that path would answer «no
// question pending, zero rounds» for EVERY ticket: a clarification requested on every round, forever, without
// ever calling a person. Not reading is better than reading something false, so from here on
// either the system says the state, or the gate declares it did not read it.
import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, writeFileSync, chmodSync, rmSync} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const GATE = path.join(ROOT, 'skills/tickets-triage/scripts/clarification-state.mjs')

/** A fake `cyi` in a throwaway PATH: what the command answers is decided by the test. */
function withCyi(body) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'cyi-fake-'))
  const fake = path.join(dir, 'cyi')
  writeFileSync(fake, `#!/bin/sh\n${body}\n`)
  chmodSync(fake, 0o755)
  return dir
}

function run(cyiDir, args, stdin = '') {
  const output = execFileSync('node', [GATE, ...args], {
    encoding: 'utf8',
    input: stdin,
    env: {...process.env, PATH: `${cyiDir}:${process.env.PATH}`},
  })
  return JSON.parse(output)
}

/** Like `run`, but for the cases where the command MUST refuse: returns exit code and stderr. */
function runExpectingFailure(cyiDir, args, stdin = '') {
  try {
    execFileSync('node', [GATE, ...args], {
      encoding: 'utf8',
      input: stdin,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: {...process.env, PATH: `${cyiDir}:${process.env.PATH}`},
    })
  } catch (error) {
    return {code: error.status, stderr: error.stderr ?? '', stdout: error.stdout ?? ''}
  }
  assert.fail('the command succeeded, but this test expects it to refuse')
}

test('the system says the state, and the discussion is not even read', () => {
  const dir = withCyi(`echo '{"data":{"state":"waiting","cycles":2,"has_reply":false,"rounds":[]}}'`)
  try {
    // The discussion would say the OPPOSITE: no marker, so «workable». The system
    // wins, and that is the point of the ticket.
    const stdin = JSON.stringify({data: [{id: 'c1', body: 'resoconto aggiornato alla versione 2'}]})
    const result = run(dir, ['state', '--ticket', 'CYRA-132', '--project', 'CYRA'], stdin)

    assert.equal(result.state, 'waiting')
    assert.equal(result.cycles, 2)
    assert.equal(result.source, 'system')
  } finally {
    rmSync(dir, {recursive: true, force: true})
  }
})

test('while waiting the gate says to wait, not to proceed', () => {
  const dir = withCyi(`echo '{"data":{"state":"waiting","cycles":1,"has_reply":false,"rounds":[]}}'`)
  try {
    const result = run(dir, ['decide', '--ticket', 'CYRA-132', '--project', 'CYRA', '--needs-decision', 'false'])

    assert.equal(result.decision.action, 'wait')
    assert.equal(result.decision.workable, false)
  } finally {
    rmSync(dir, {recursive: true, force: true})
  }
})

// A network failure is not an answer. Declaring «all fine» here would send a machine to
// work a ticket that is waiting for a person.
test('if the state cannot be read it waits, it never proceeds', () => {
  const dir = withCyi(`echo 'network error' >&2; exit 1`)
  try {
    const result = run(dir, ['decide', '--ticket', 'CYRA-132', '--project', 'CYRA', '--needs-decision', 'false'])

    assert.equal(result.status.state, 'unreadable')
    assert.equal(result.decision.action, 'wait')
    assert.equal(result.decision.phase, 'waiting')
    assert.notEqual(result.decision.action, 'proceed')
  } finally {
    rmSync(dir, {recursive: true, force: true})
  }
})

// CYSK-36 — the missing command was the last case where the discussion was read again. A
// machine with the old CLI is not a machine that knows the state: it is a machine that does not. Now
// it says so, and the gate makes it wait — never proceed, which would send it to work a ticket on hold.
test('with the command missing there is no fallback on the discussion: the state stays unreadable', () => {
  const dir = withCyi(`echo 'command clarifications not found' >&2; exit 127`)
  try {
    // The discussion carries the marker of a pending question: before, that was enough to produce a state.
    const stdin = JSON.stringify({
      data: [{id: 'c1', body: '<!-- closeyourit-autopilot:waiting:v1 cycle=1 --> Quale ambiente?'}],
    })
    const result = run(dir, ['state', '--ticket', 'CYRA-132', '--project', 'CYRA'], stdin)

    assert.equal(result.state, 'unreadable')
    assert.equal(result.source, 'unreadable')
    assert.notEqual(result.source, 'comments')
  } finally {
    rmSync(dir, {recursive: true, force: true})
  }
})

test('with the command missing the gate makes it wait, not proceed', () => {
  const dir = withCyi(`echo 'command clarifications not found' >&2; exit 127`)
  try {
    const result = run(dir, ['decide', '--ticket', 'CYRA-132', '--project', 'CYRA', '--needs-decision', 'false'])

    assert.equal(result.status.state, 'unreadable')
    assert.equal(result.decision.action, 'wait')
    assert.equal(result.decision.workable, false)
  } finally {
    rmSync(dir, {recursive: true, force: true})
  }
})

// Without ticket and project there is nothing left to read: the discussion is not a source. Failing
// plainly is the only honest answer — returning an invented state would be the old defect.
test('without ticket and project the command refuses, instead of reading the discussion', () => {
  const dir = withCyi(`echo 'should not have been called' >&2; exit 1`)
  try {
    const stdin = JSON.stringify({data: [{id: 'c1', body: 'nessun marcatore'}]})
    const result = runExpectingFailure(dir, ['state'], stdin)

    assert.equal(result.code, 2)
    assert.equal(result.stdout, '', 'a refusal must not look like a state that was read')
    assert.match(result.stderr, /--ticket/)
    assert.match(result.stderr, /--project/)
  } finally {
    rmSync(dir, {recursive: true, force: true})
  }
})

test('the decide mode also demands ticket and project', () => {
  const dir = withCyi(`echo 'should not have been called' >&2; exit 1`)
  try {
    const result = runExpectingFailure(dir, ['decide', '--needs-decision', 'false'])

    assert.equal(result.code, 2)
    assert.equal(result.stdout, '')
  } finally {
    rmSync(dir, {recursive: true, force: true})
  }
})

// The test that gives the ticket its name: whatever the discussion says, it does not enter the decision.
test('the discussion does not change the state even when it carries the marker', () => {
  const dir = withCyi(`echo '{"data":{"state":"ready","cycles":0,"has_reply":false,"rounds":[]}}'`)
  try {
    const stdin = JSON.stringify({
      data: [{id: 'c1', body: '<!-- closeyourit-autopilot:escalated:v1 cycle=2 --> serve il team'}],
    })
    const result = run(dir, ['decide', '--ticket', 'CYRA-132', '--project', 'CYRA', '--needs-decision', 'false'], stdin)

    assert.equal(result.status.state, 'ready')
    assert.equal(result.status.source, 'system')
    assert.equal(result.decision.action, 'proceed')
  } finally {
    rmSync(dir, {recursive: true, force: true})
  }
})
