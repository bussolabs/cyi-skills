// skill-enums-listed.test.mjs — CYSK-34: the values the contract allows are written in the prompt.
//
// On 2026-09-02 the model invented `failure.category: "unrelated_pre_existing_failure"` and
// `acceptance_evidence.status: "pending"`, and once a JSON with keys no version of the
// contract ever had (`ticket`, `branch`, `pr_url`, `dod_mapping`). The host discarded them all and
// the server learned nothing. The reason was simple: the instructions showed ONE example value
// per field and never the list. What is not written in the prompt, the model invents.
//
// Here the vendored contract is read and every enum value the model must
// choose is required to appear in the autopilot instructions, and every JSON example of the skills to use only keys
// the contract knows.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8')
const schema = (v) => JSON.parse(read(`test/contracts/agent-result/${v}/schema.json`))
const defs = (v) => schema(v).definitions ?? schema(v).$defs

const V2 = defs('v2')
const V1 = defs('v1')

const ENUM = {
  'failure.category': V2.failure.properties.category.enum,
  'acceptance_evidence.status': V2.work_report.properties.acceptance_evidence.items.properties.status.enum,
  'acceptance_evidence.source': V2.work_report.properties.acceptance_evidence.items.properties.source.enum,
  'tests.status': V2.work_report.properties.tests.items.properties.status.enum,
}

test('the autopilot lists every allowed value for the enums the model must choose', () => {
  const text = read('skills/tickets-implement/SKILL.md')
  for (const [field, values] of Object.entries(ENUM)) {
    assert.ok(Array.isArray(values) && values.length > 0, `${field}: enum not read from the contract`)
    for (const v of values) {
      assert.match(text, new RegExp('`' + v + '`'), `${field}: the value "${v}" is not written in skills/tickets-implement/SKILL.md`)
    }
  }
})

/** The ```json blocks of a markdown file, already parsed. */
function examples(p) {
  const text = read(p)
  const blocks = [...text.matchAll(/```json[ \t]*\n([\s\S]*?)\n[ \t]*```/g)].map((m) => m[1])
  return blocks.map((b) => { try { return JSON.parse(b) } catch { return null } }).filter(Boolean)
}

/** The keys the contract allows for an object, following $refs one level deep. */
function keys(def, version) {
  const D = version === 'v2' ? V2 : V1
  const resolve = (x) => (x && x.$ref ? D[x.$ref.split('/').pop()] : x)
  const o = resolve(def)
  return Object.keys(o.properties ?? {})
}

const CASES = [
  ['skills/tickets-implement/references/autopilot-flow.md', 'autopilot_result', 'v2'],
  ['skills/tickets-release-staging/SKILL.md', 'closer_staging_result', 'v1'],
  ['skills/tickets-release-production/SKILL.md', 'closer_production_result', 'v1'],
]

for (const [file, def, version] of CASES) {
  test(`the JSON examples of ${file} use only keys the ${version} contract knows`, () => {
    const list = examples(file)
    assert.ok(list.length > 0, `${file}: no readable JSON example`)
    const definition = (version === 'v2' ? V2 : V1)[def]
    const allowed = new Set(keys(definition, version))
    // Where the contract is closed (`additionalProperties: false`) every extra key is a rejection;
    // where it is open (the v1 closers) extra keys are allowed, but the required ones must be there.
    // For v2 the examples stay closed even if the contract is open: they are what the model copies,
    // and a key invented in there becomes a key invented in every delivery.
    const closed = definition.additionalProperties === false || version === 'v2'
    for (const e of list) {
      for (const k of definition.required ?? []) assert.ok(k in e, `${file}: the required key "${k}" is missing`)
      if (closed) for (const k of Object.keys(e)) assert.ok(allowed.has(k), `${file}: the key "${k}" does not exist in ${def} (${version})`)
      if (e.work_report) {
        const wr = new Set(keys(V2.work_report, 'v2'))
        for (const k of Object.keys(e.work_report)) assert.ok(wr.has(k), `${file}: work_report.${k} does not exist in the contract`)
        for (const t of e.work_report.tests ?? []) assert.ok(ENUM['tests.status'].includes(t.status), `${file}: tests.status "${t.status}"`)
        for (const a of e.work_report.acceptance_evidence ?? []) {
          assert.ok(ENUM['acceptance_evidence.status'].includes(a.status), `${file}: acceptance_evidence.status "${a.status}"`)
          assert.ok(ENUM['acceptance_evidence.source'].includes(a.source), `${file}: acceptance_evidence.source "${a.source}"`)
        }
      }
      if (e.failure) assert.ok(ENUM['failure.category'].includes(e.failure.category), `${file}: failure.category "${e.failure.category}"`)
    }
  })
}

// The examples must also show the «awkward» values: what is not seen is not used.
test('the autopilot examples show partial, missing and not_run, not only the happy path', () => {
  const text = read('skills/tickets-implement/references/autopilot-flow.md')
  for (const v of ['"partial"', '"missing"', '"not_run"']) assert.ok(text.includes(v), `an example with ${v} is missing`)
})

// CYRA-876: every example left `deviations` and `risks` empty, so the model never saw their shape and
// wrote deviations as plain strings. The host rejected the whole delivery (C422-WORKFLOW-001).
test('the autopilot examples show one filled item for every object list of the work report', () => {
  const reports = examples('skills/tickets-implement/references/autopilot-flow.md').map((e) => e.work_report).filter(Boolean)
  const resolve = (x) => (x && x.$ref ? V2[x.$ref.split('/').pop()] : x)
  for (const [field, def] of Object.entries(V2.work_report.properties)) {
    const item = resolve(def.items)
    if (def.type !== 'array' || item?.type !== 'object') continue
    const filled = reports.flatMap((r) => r[field] ?? [])
    assert.ok(filled.length > 0, `work_report.${field}: no example shows a filled item`)
    for (const entry of filled) {
      assert.equal(typeof entry, 'object', `work_report.${field}: an example item is not an object`)
      for (const k of item.required ?? []) assert.ok(k in entry, `work_report.${field}: the example lacks "${k}"`)
      for (const k of Object.keys(entry)) assert.ok(k in item.properties, `work_report.${field}: "${k}" is not in the contract`)
    }
  }
})

// CYRA-877: the model does not always open references/autopilot-flow.md, so the example there is not
// enough. The shape of every object list of the work report must be written in SKILL.md itself.
test('SKILL.md names the keys of every object list of the work report', () => {
  const text = read('skills/tickets-implement/SKILL.md')
  const resolve = (x) => (x && x.$ref ? V2[x.$ref.split('/').pop()] : x)
  for (const field of ['risks', 'deviations']) {
    const item = resolve(V2.work_report.properties[field].items)
    const line = text.split('\n').find((l) => l.includes(`work_report.${field}[]`))
    assert.ok(line, `SKILL.md has no rule line for work_report.${field}[]`)
    for (const k of item.required) assert.ok(line.includes(k), `work_report.${field}[]: SKILL.md does not name "${k}"`)
  }
})
