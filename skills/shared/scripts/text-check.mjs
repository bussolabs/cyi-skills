#!/usr/bin/env node
// text-check.mjs — shape check of a ticket's long texts (CYAU-124).
//
// It warns, it does NOT block: same philosophy as the character counter in the web form. The authority on
// limits stays the server-side validation (LengthBudget), identical for web, CLI and API — here the
// SHAPE is checked, which no validation can enforce. Exit 0 even with ok:false: a negative verdict is
// a result, not a script failure. Exit 2 only for unusable input (missing file,
// unknown shape), so the caller can tell "text to fix" from "wrong call".
//
// The labels are LITERAL Italian strings, not translatable: they appear in the ticket, Italian
// people read them and Ticketing::AdviceLines parses them server-side. Changing them here without
// changing them in commons/knowledge-base/global/closeyourit-writing.md and in ../writing.md breaks the contract.
//
// Usage:
//   text-check.mjs --file <path> --shape <analysis|report>

import {readFileSync} from 'node:fs'

// ── The contract ──────────────────────────────────────────────────────────────────────────────────

const ADVICE = 'Consigli'

// The labels allowed per shape, in order. `required` is the one without which the text has no
// head: the rest appears only when it has content.
const SHAPES = {
  analysis: {labels: ['Approccio', 'Perché', "Perche'", 'Rischi', 'Aperto', ADVICE], required: 'Approccio', target: 900, cap: 1_500},
  report: {labels: ['Fatto', 'Come si prova', 'Da sapere', 'Rischi', ADVICE], required: 'Fatto', target: 4_000, cap: 20_000},
}

// All the vocabulary labels, to tell "label of another field" (a placement error,
// fixed by moving the text) from "invented label" (a vocabulary error).
// `Perché` appears in two forms because headless skills write without accents when the shell
// mangles them: it is the same concept, not two labels.
const KNOWN_LABELS = ['Fatto', 'Approccio', 'Perché', "Perche'", 'Come si prova', 'Da sapere', 'Rischi', 'Aperto', ADVICE]

const MAX_WORDS_PER_LINE = 25
// Below this threshold a piece of advice does not stand on its own: it will become the title of another
// ticket, read by someone who does not know where it comes from. "Sistemare anche l'altro" is below;
// a real sentence is not.
const MIN_ADVICE_WORDS = 6

const LABEL_LINE = /^\*\*([^*:]+):\*\*/
const BULLET_LINE = /^\s*[-*]\s+\S/
const HEADING_LINE = /^#{1,6}\s/

function fail(message) {
  process.stderr.write(`text-check: ${message}\n`)
  process.exit(2)
}

// ── The check ─────────────────────────────────────────────────────────────────────────────────────

/** Verdict on the text. Pure: no file reads, no exit — data only. */
function checkText(text, shape) {
  const findings = []
  const add = (code, message, extra = {}) => findings.push({code, message, ...extra})
  const body = text.trim()

  if (!body) {
    add('empty', 'il testo e\' vuoto')
    return {ok: false, shape: shape.name, chars: 0, findings}
  }

  const lines = text.split('\n')
  const chars = [...body].length // codepoints, as the server (Ruby) counts them, not UTF-16 units

  if (chars > shape.cap) add('over-cap', `${chars} caratteri: oltre il tetto di ${shape.cap}`, {chars, cap: shape.cap})
  else if (chars > shape.target) add('over-target', `${chars} caratteri: oltre il bersaglio di ${shape.target}`, {chars, target: shape.target})

  const seen = collectLabels(lines)
  if (!seen.some((l) => l.name === shape.required)) {
    add('missing-label', `manca l'etichetta obbligatoria **${shape.required}:**`, {label: shape.required})
  }
  for (const label of seen) {
    if (shape.labels.includes(label.name)) continue
    const known = KNOWN_LABELS.includes(label.name)
    // A vocabulary label belonging to another field is a different error from an invented one:
    // the first is fixed by moving the text, the second by rewriting it.
    if (known) add('label-wrong-field', `**${label.name}:** non appartiene a questo campo`, {label: label.name, line: label.line})
    else add('unknown-label', `**${label.name}:** non e' del vocabolario`, {label: label.name, line: label.line})
  }

  lines.forEach((line, index) => {
    if (HEADING_LINE.test(line)) add('heading', 'gli heading non stanno nei campi di un ticket', {line: index + 1})
    const words = countWords(line)
    if (words > MAX_WORDS_PER_LINE) {
      add('long-line', `riga di ${words} parole: il limite e' ${MAX_WORDS_PER_LINE}`, {line: index + 1, words})
    }
  })

  checkAdvice(lines, add)

  return {ok: findings.length === 0, shape: shape.name, chars, findings}
}

/** The labels written in the text, in the order they appear. */
function collectLabels(lines) {
  const out = []
  lines.forEach((line, index) => {
    const match = line.match(LABEL_LINE)
    if (match) out.push({name: match[1].trim(), line: index + 1})
  })
  return out
}

/** The words of a line, net of the label marker and the list dash. */
function countWords(line) {
  return line
    .replace(LABEL_LINE, '')
    .replace(/^\s*[-*]\s+/, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length
}

/**
 * `Consigli:` is the only label with a constrained shape, because it is the only one that becomes a link:
 * every line opens a new, pre-filled ticket. A section written as a paragraph produces
 * no link — it disappears without a word, and that is exactly how advice gets lost
 * today. Same reading as Ticketing::AdviceLines server-side: if one changes, the other changes too.
 */
function checkAdvice(lines, add) {
  const start = lines.findIndex((line) => {
    const match = line.match(LABEL_LINE)
    return match && match[1].trim() === ADVICE
  })
  if (start === -1) return // no advice: legitimate, not a finding

  // The section ends at the first empty line or at the next label, like the server's parser.
  const bullets = []
  let sawSomething = false
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i]
    if (!line.trim()) break
    if (LABEL_LINE.test(line)) break
    sawSomething = true
    if (BULLET_LINE.test(line)) bullets.push({text: line, line: i + 1})
  }

  if (!sawSomething || bullets.length === 0) {
    add('advice-not-a-list', `sotto **${ADVICE}:** serve un elenco puntato, una riga per consiglio`, {line: start + 1})
    return
  }
  for (const bullet of bullets) {
    const words = countWords(bullet.text)
    if (words < MIN_ADVICE_WORDS) {
      add('advice-too-short', 'il consiglio non si legge da solo: diventera\' il titolo di un altro ticket', {line: bullet.line, words})
    }
  }
}

// ── CLI ──────────────────────────────────────────────────────────────────────────────────────────

/** Minimal --flag parser, same mould as clarification-state.mjs. */
function parseArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('--')) continue
    const next = argv[i + 1]
    out[a.slice(2)] = next !== undefined && !next.startsWith('--') ? argv[++i] : 'true'
  }
  return out
}

const args = parseArgs(process.argv.slice(2))
if (!args.file) fail('serve --file <path>')
const shapeName = args.shape
if (!shapeName || !SHAPES[shapeName]) {
  fail(`--shape sconosciuto: "${shapeName ?? ''}" (attesi: ${Object.keys(SHAPES).join(', ')})`)
}

let text
try {
  text = readFileSync(args.file, 'utf8')
} catch (error) {
  fail(`non riesco a leggere ${args.file}: ${error.message}`)
}

const verdict = checkText(text, {name: shapeName, ...SHAPES[shapeName]})
process.stdout.write(`${JSON.stringify(verdict, null, 2)}\n`)
