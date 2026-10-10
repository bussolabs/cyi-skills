#!/usr/bin/env node
// clarification-state.mjs — deterministic clarification gate for the triage skill.
//
// This script only READS. Composing the comment with the questions used to live here
// (`compose-questions`/`compose-escalation`) and was removed with CYAU-109: the skill can no
// longer post — the body is free text and the guardrails refuse every command containing it —
// so the comment is written by the server when the result is delivered (CYRA-215).
//
// CYSK-36 — the clarification cycle state has ONE source: the clarifications endpoint, read here
// through `cyi tickets clarifications --json` (contract `agent-clarification/v1`). The second
// path — re-parsing the waiting-for-answer marker (an HTML comment ending in `:v1`) from the comment text — no
// longer exists. It was the fallback for machines with the old CLI, and that is exactly where it does
// the worst damage: when the server stops writing the marker (step 3 of the transition, in the
// contract's README) that fallback would answer «ready, cycles 0» for EVERY ticket, i.e. a clarification
// requested on every round, forever, without ever calling a person. While it stayed here, step 3
// could not start. Not reading is better than reading something false: if the state cannot be obtained
// from the system, this script declares it `unreadable` and the gate makes it wait.
//
// Usage (ticket and project are mandatory: without them there is nothing to read):
//   clarification-state.mjs state --ticket <CODE> --project <KEY>
//   clarification-state.mjs decide --ticket <CODE> --project <KEY> --needs-decision <true|false> [--limit N]
// Both modes print a single JSON object on stdout.

import {execFileSync} from 'node:child_process'

const DEFAULT_LIMIT = 2

// CYSK-33 — the states the `agent-clarification/v1` contract allows in the system's answer.
// `unreadable` is NOT here: it is not a system state, it is the way of saying «it could not be
// read» (CYRA-628).
//
// The list stays written here because this script runs inside a headless session, invoked by
// absolute path, and must not depend on a file outside the skill to decide whether a ticket is
// workable. The tests keep it honest: `test/clarification-contract.test.mjs` takes the states
// from the vendored schema and demands that each one be recognized — if the contract adds one,
// CI turns red here, not in production.
const CONTRACT_STATES = ['ready', 'waiting', 'escalated']

function fail(message) {
  process.stderr.write(`clarification-state: ${message}\n`)
  process.exit(2)
}

/**
 * CYSK-36 — «unreadable» stays a valid answer on stdout (the gate turns it into waiting),
 * but the reason is not lost: it goes to stderr, where whoever reads the logs tells a CLI to update
 * from an endpoint answering badly. Before, the missing-command branch fell back silently.
 */
function unreadable(reason) {
  process.stderr.write(`clarification-state: state unreadable (${reason})\n`)
  return {outcome: 'unreadable'}
}

// ── CYRA-628 ─────────────────────────────────────────────────────────────────────────────────────
//
// The SYSTEM knows the state, and it is the only one that really knows it. Reading it from the
// discussion meant guessing it: it was enough for the system itself to write any line — «report
// updated to version 2» — for it to be mistaken for a reply and the ticket to restart
// without anyone having replied. Meanwhile the store kept saying «waiting».
//
// CYSK-36 — there is no fallback any more, not even when the command is missing altogether. A machine
// with the old CLI is not a machine that knows the state: it is a machine that does not, and now it
// says so. Any failure — transport, broken JSON, missing command — comes out as «state unreadable»,
// which counts as waiting and never as «workable»; the real reason ends up on stderr, for whoever
// reads the logs.
function stateFromSystem(ticket, project) {
  try {
    const raw = execFileSync('cyi', ['tickets', 'clarifications', ticket, '-p', project, '--json'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const payload = JSON.parse(raw)
    const data = payload?.data ?? payload
    // CYSK-33 — a state the contract does not allow does not become a state. Before, being a string
    // was enough: an unknown `state` — a server typo, a newer version of the
    // endpoint, an answer from another command — was recognized by no branch of the
    // gate and ended up on `proceed`, i.e. a green light on a ticket that might be on hold. The
    // automator's twin copy already discarded it (`parseSystemClarificationState`): here parity had
    // been lost silently, and that is the defect this ticket closes.
    if (typeof data?.state !== 'string' || !CONTRACT_STATES.includes(data.state))
      return unreadable(`state outside the contract: ${JSON.stringify(data?.state)}`)

    // ...and the two fields the gate USES are not guessed either. `cycles` (integer >= 0) and
    // `has_reply` (boolean) are mandatory in the contract: missing or of another shape they counted as
    // `0` and `false`, i.e. «no round, no reply» — the most dangerous value to invent, because it
    // takes a ticket on its second round back to the first and postpones escalation forever.
    // `rounds` is not required: nothing here ever looks inside it.
    if (!Number.isInteger(data.cycles) || data.cycles < 0)
      return unreadable(`invalid cycle count: ${JSON.stringify(data.cycles)}`)
    if (typeof data.has_reply !== 'boolean')
      return unreadable(`malformed has_reply: ${JSON.stringify(data.has_reply)}`)

    return {
      outcome: 'read',
      state: {
        state: data.state,
        cycles: data.cycles,
        hasReply: data.has_reply,
        // The id of the comment with the question is not in the system's answer: whoever uses it
        // looks it up among the comments. Better empty than invented.
        questionId: '',
        source: 'system',
      },
    }
  } catch (error) {
    const text = `${error?.stderr ?? ''}${error?.stdout ?? ''}${error?.message ?? ''}`.trim()
    // The missing command (old CLI) is no longer a special case: it is one way of not knowing the
    // state like the others. It stays distinct only in the reason written to stderr, which says what to do.
    const missing = error?.code === 'ENOENT' || /not found|command .* not found/i.test(text)
    return unreadable(missing ? `clarifications command not available: update the CLI (${text})` : text)
  }
}

/** Decide the gate action. Pure. Mirrors decideClarification. */
function decideClarification(status, needsDecision, limit) {
  if (!Number.isInteger(limit) || limit < 1) fail(`invalid limit: "${limit}" (expected integer >= 1)`)
  const cycles = status.cycles

  // CYRA-628 — it was not possible to look. No guessing and no declaring «all
  // fine»: the ticket stays where it is, the slot is freed and it is retried later. Never `proceed`,
  // which would send a machine to work a ticket that is waiting for a reply.
  if (status.state === 'unreadable') {
    return decide('wait', status.state, cycles, limit, [
      'Clarification state could not be read: leaving the ticket as it is and retrying later',
      'Not a green light — an unreadable state is never «nothing pending»',
    ])
  }

  if (status.state === 'escalated') {
    return decide('escalate', status.state, cycles, limit, [
      `Ticket already escalated at cycle ${cycles}/${limit}: needs the team, no new automatic round`,
    ])
  }
  if (status.state === 'waiting') {
    return decide('wait', status.state, cycles, limit, [
      `Ticket is waiting for a reply (cycle ${cycles}/${limit}): not workable now`,
      'Slot stays free and the queue continues — the question is already posted',
    ])
  }
  if (needsDecision) {
    if (cycles >= limit) {
      return decide('escalate', status.state, cycles, limit, [
        `Reached the limit of ${limit} clarification cycles without a useful reply (cycle ${cycles}): needs the team`,
        'No third automatic round (DoD: at most two cycles, then escalation)',
      ])
    }
    const nextCycle = cycles + 1
    return decide('ask', status.state, nextCycle, limit, [
      `A required functional decision is missing: post a question at cycle ${nextCycle}/${limit}`,
      'Release the slot and continue the queue — the ticket waits for the reply',
    ])
  }
  if (status.hasReply) {
    return decide('resume', status.state, cycles, limit, [
      `A reply arrived to the cycle ${cycles}/${limit} question: the ticket is workable again`,
    ])
  }
  return decide('proceed', status.state, cycles, limit, ['No pending clarification: the ticket is workable'])
}

function decide(action, state, cycle, limit, reasons) {
  const workable = action === 'proceed' || action === 'resume'
  const requiresHuman = action === 'escalate'
  const phase = workable ? null : action === 'escalate' ? 'blocked' : 'waiting'
  return {action, state, cycle, limit, workable, requiresHuman, phase, reasons}
}

// ── CLI ──────────────────────────────────────────────────────────────────────────────────────────

/** Minimal --flag parser. Repeated flags collect into an array. */
function parseArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('--')) continue
    const key = a.slice(2)
    const next = argv[i + 1]
    const val = next !== undefined && !next.startsWith('--') ? argv[++i] : 'true'
    if (out[key] === undefined) out[key] = val
    else if (Array.isArray(out[key])) out[key].push(val)
    else out[key] = [out[key], val]
  }
  return out
}

function main() {
  const [mode, ...rest] = process.argv.slice(2)
  const args = parseArgs(rest)
  const print = (obj) => process.stdout.write(JSON.stringify(obj) + '\n')

  // CYSK-36 — the state is asked of the system, full stop. Ticket and project no longer have a fallback
  // behind them: if they are missing there is nothing to read, and inventing a state is exactly the
  // defect this ticket closes. Stop plainly, with exit code 2 and without printing
  // anything on stdout — a refusal must never look like a state that was read.
  const askSystem = () => {
    if (!args.ticket || !args.project) {
      fail('--ticket and --project are required (the state is read from the system, not from comments)')
    }

    const result = stateFromSystem(args.ticket, args.project)
    if (result.outcome === 'read') return result.state

    return {state: 'unreadable', cycles: 0, hasReply: false, questionId: '', source: 'unreadable'}
  }

  if (mode === 'state') {
    return print(askSystem())
  }
  if (mode === 'decide') {
    const status = askSystem()
    const needsDecision = args['needs-decision'] === 'true'
    const limit = args.limit ? Number(args.limit) : DEFAULT_LIMIT
    return print({status, decision: decideClarification(status, needsDecision, limit)})
  }
  fail(`unknown mode: "${mode ?? ''}" (expected: state | decide)`)
}

main()
