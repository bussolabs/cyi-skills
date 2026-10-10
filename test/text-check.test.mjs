// text-check.test.mjs — the shape check of a ticket's long texts (CYAU-124).
//
// The script warns and does not block: the only way to notice it stopped seeing something is
// a test that puts a wrong text in front of it and demands the finding. The cases below are the
// real defects measured on tickets before the rule — a wall of prose without labels, an analysis that
// saturates the limit, Consigli written as a paragraph instead of a list.
import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const CHECK = path.join(ROOT, 'skills/shared/scripts/text-check.mjs')

/** Runs the check on a text and returns the JSON verdict. Exit 0 even when ok:false. */
function check(text, shape) {
  const dir = mkdtempSync(path.join(tmpdir(), 'cyi-textcheck-'))
  const file = path.join(dir, 'text.txt')
  writeFileSync(file, text)
  const out = execFileSync('node', [CHECK, '--file', file, '--shape', shape], {encoding: 'utf8'})
  return JSON.parse(out)
}

/** The finding codes, to assert on them instead of on the message text. */
const codes = (verdict) => verdict.findings.map((f) => f.code)

const GOOD_REPORT = `**Fatto:** recinto bwrap chiuso, CI verde su entrambi i job (run 30989763581).

**Da sapere:** su Ubuntu 24.04 il sysctl blocca gli user namespace ai processi non-root.
Da root funziona, da utente normale muore con "setting up uid map: Permission denied".

**Rischi:** il job Linux gira solo fuori dalle PR.

**Consigli:**
- Gli altri host della fleet non hanno il profilo AppArmor per bwrap: stessa trappola.
`

const GOOD_ANALYSIS = `**Approccio:** nuovo PORO Ticketing::AdviceLines, stampo di CommentShape.

**Perche':** precompila e non crea, perche' una riga di consiglio non ha scenari.

**Rischi:** un ticket di origine di un'altra organizzazione non collega niente.
`

test('a well-written report passes without findings', () => {
  const verdict = check(GOOD_REPORT, 'report')
  assert.equal(verdict.ok, true)
  assert.deepEqual(verdict.findings, [])
})

test('a well-written analysis passes without findings', () => {
  const verdict = check(GOOD_ANALYSIS, 'analysis')
  assert.equal(verdict.ok, true)
})

test('a wall of prose without labels is rejected', () => {
  // The real 2,217-character comment from CYAU-123, shortened: no labels,
  // very long sentences. It is the defect the rule was born to remove.
  const wall = [
    'Pronto per la review. CI verde su entrambi i job (run 30989763581): verify success, write-confinement reale su Linux success sul runner hetzner-ci, e quindi la prova col kernel vero non e\' piu\' soltanto locale come era prima di questo giro di lavoro.',
    '',
    'Quattro giri di review hanno trovato quattro difetti reali nel recinto, tutti quanti verificati sul campo prima di correggerli uno per uno con calma e senza fretta alcuna.',
  ].join('\n')
  const verdict = check(wall, 'report')
  assert.equal(verdict.ok, false)
  assert.ok(codes(verdict).includes('missing-label'), 'the finding on the mandatory label is missing')
  assert.ok(codes(verdict).includes('long-line'), 'the finding on long lines is missing')
})

test('the long-line finding says which line', () => {
  const text = `**Fatto:** ${'parola '.repeat(40)}fine.`
  const verdict = check(text, 'report')
  const finding = verdict.findings.find((f) => f.code === 'long-line')
  assert.equal(finding.line, 1)
  assert.ok(finding.words > 25)
})

test('above the target it warns, below the limit', () => {
  // 1,100 characters: above the 900 target, below the 1,500 limit. One finding, not two.
  const text = `**Approccio:** ${'x'.repeat(1_100)}`
  const verdict = check(text, 'analysis')
  assert.ok(codes(verdict).includes('over-target'))
  assert.ok(!codes(verdict).includes('over-cap'), 'below the limit there must be no limit finding')
})

test('above the limit it warns about both', () => {
  const text = `**Approccio:** ${'x'.repeat(1_600)}`
  const verdict = check(text, 'analysis')
  assert.ok(codes(verdict).includes('over-cap'))
})

test('Consigli written as a paragraph instead of a list is rejected', () => {
  const text = `${GOOD_REPORT.split('**Consigli:**')[0]}**Consigli:**\nBisognerebbe sistemare anche gli altri host della fleet.\n`
  const verdict = check(text, 'report')
  assert.equal(verdict.ok, false)
  assert.ok(codes(verdict).includes('advice-not-a-list'))
})

test('advice that does not stand on its own is rejected', () => {
  const text = `${GOOD_REPORT.split('**Consigli:**')[0]}**Consigli:**\n- Sistemare anche l'altro.\n`
  const verdict = check(text, 'report')
  assert.ok(codes(verdict).includes('advice-too-short'))
})

test('headings do not belong in ticket fields', () => {
  const text = `**Fatto:** tutto a posto.\n\n## Dettagli\n\ntesto.\n`
  const verdict = check(text, 'report')
  assert.ok(codes(verdict).includes('heading'))
})

test('an invented label is reported', () => {
  const text = `**Fatto:** tutto a posto.\n\n**Note aggiuntive:** qualcosa d'altro.\n`
  const verdict = check(text, 'report')
  assert.ok(codes(verdict).includes('unknown-label'))
})

test('a label from another field is reported', () => {
  // Approccio: belongs to the technical analysis, not the report. Mixing them is the easiest way to
  // break the reader's habit, and it slips through if only the label's existence is checked.
  const text = `**Fatto:** tutto a posto.\n\n**Approccio:** e adesso spiego come lo farei.\n`
  const verdict = check(text, 'report')
  assert.ok(codes(verdict).includes('label-wrong-field'))
})

test('empty text does not pass as good', () => {
  const verdict = check('   \n\n', 'report')
  assert.equal(verdict.ok, false)
  assert.ok(codes(verdict).includes('empty'))
})

test('an unknown shape is an error, not an ok verdict', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cyi-textcheck-'))
  const file = path.join(dir, 'text.txt')
  writeFileSync(file, 'qualcosa')
  assert.throws(() => execFileSync('node', [CHECK, '--file', file, '--shape', 'commento'], {stdio: 'pipe'}))
})

test('a file that does not exist is an error', () => {
  assert.throws(() => execFileSync('node', [CHECK, '--file', '/nessun/file.txt', '--shape', 'report'], {stdio: 'pipe'}))
})
