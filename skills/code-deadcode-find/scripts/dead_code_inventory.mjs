#!/usr/bin/env node
// dead_code_inventory.mjs — static inventory of dead-code candidates.
//
// The scanner behind the unused-code map: it COLLECTS AND NORMALIZES, it does not decide, write
// or delete. The reading (verdicts, thresholds, tickets) lives in SKILL.md.
//
// The number that drives the design: a measurement taken on the plan found 484 «never referenced» classes
// and almost all were alive — resolved by the framework by convention (controllers, jobs, migrations…).
// That is why the CONVENTIONAL family never produces candidates statically: it is suppressed
// and COUNTED, never silently downgraded.
//
// No AST on purpose: there is no dependency-free Ruby parser in Node, and writing one
// would be the most fragile piece of the project. The limit is declared in the report: `define_method` and
// `def`s inside `class_eval` are not seen; reflection (`send`, `constantize`, …) marks the
// file and the candidate never rises above Ipotesi.
import {execFileSync} from 'node:child_process'
import {readFileSync, existsSync} from 'node:fs'
import path from 'node:path'

const args = process.argv.slice(2)
const flags = new Set(args.filter((a) => a.startsWith('--')))
const values = {}
for (let i = 0; i < args.length; i += 1) {
  if (args[i] === '--coverage' || args[i] === '--max-age-days' || args[i] === '--minimum-coverage-line') {
    values[args[i]] = args[i + 1]
  }
}
const repo = args.find((a) => !a.startsWith('--') && a !== values['--coverage'] && a !== values['--max-age-days'] && a !== values['--minimum-coverage-line'])
if (!repo) {
  process.stderr.write('Uso: node dead_code_inventory.mjs <repo> [--json] [--coverage <path>] [--no-coverage] [--max-age-days N]\n')
  process.exit(2)
}

const MAX_AGE_DAYS = Number(values['--max-age-days'] ?? 30)
const MINIMUM_COVERAGE_LINE = Number(values['--minimum-coverage-line'] ?? 90)

function git(cwd, ...argv) {
  return execFileSync('git', argv, {cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024})
}

// --- git identity --------------------------------------------------------------------------------
const toplevel = git(repo, 'rev-parse', '--show-toplevel').trim()
const head = git(repo, 'rev-parse', 'HEAD').trim()
const commonDir = path.resolve(toplevel, git(repo, 'rev-parse', '--git-common-dir').trim())
const gitDir = path.resolve(toplevel, git(repo, 'rev-parse', '--git-dir').trim())
if (commonDir !== gitDir) {
  // A linked worktree sits on a branch other than the main checkout's: measuring it would produce
  // an inventory of a revision nobody releases. Stop, do not fall back.
  process.stderr.write(`worktree collegato (${toplevel}): lo scanner misura solo checkout principali\n`)
  process.exit(3)
}
const dirty = git(repo, 'status', '--porcelain').trim().length > 0

// --- enumeration --------------------------------------------------------------------------------
// `git ls-files -z` excludes `*-worktrees/` at the root: they are sibling directories outside the index.
const files = git(toplevel, 'ls-files', '-z').split('\0').filter(Boolean)
const TEXT_EXT = new Set(['.rb', '.erb', '.rake', '.ru', '.yml', '.yaml', '.js', '.mjs', '.ts', '.haml', '.slim', '.md', '.json', '.txt', '.sh'])
const textFiles = files.filter((f) => TEXT_EXT.has(path.extname(f)) || path.basename(f) === 'Gemfile' || path.basename(f) === 'Rakefile')

// --- token census -------------------------------------------------------------------------------
// Every occurrence of every token in EVERY tracked text file, `.erb` and `routes.rb` included: it is
// the «whoever calls it writes the name» evidence that holds up the nominal family.
const TOKEN = /[A-Za-z_][A-Za-z0-9_]*[?!]?/g
const tokenCounts = new Map() // token → {total, testOnlyTotal, files:Set}
const isTestPath = (f) => f.startsWith('spec/') || f.startsWith('test/')
const fileText = new Map()
for (const file of textFiles) {
  let text
  try { text = readFileSync(path.join(toplevel, file), 'utf8') } catch { continue }
  fileText.set(file, text)
  const seen = text.match(TOKEN) ?? []
  for (const token of seen) {
    let entry = tokenCounts.get(token)
    if (!entry) { entry = {total: 0, testTotal: 0, files: new Set()}; tokenCounts.set(token, entry) }
    entry.total += 1
    if (isTestPath(file)) entry.testTotal += 1
    entry.files.add(file)
  }
}

// --- definitions (per-line state machine, .rb only) ---------------------------------------------
// CONVENTIONAL FAMILY (the framework resolves from string/path/inheritance): suppressed, never
// a static candidate. Migrations do not even appear among the suppressed: they are not code
// anyone could call, they are applied history.
const CONVENTIONAL_ROOTS = [
  ['app/controllers/', 'controller'],
  ['app/jobs/', 'job'],
  ['app/mailers/', 'mailer'],
  ['app/serializers/', 'serializer'],
  ['config/initializers/', 'initializer'],
  ['lib/tasks/', 'rake_task'],
]
const EXCLUDED_ROOTS = ['db/migrate/']
// Framework hook names: called by convention, never by a name written by a person.
const FRAMEWORK_HOOKS = new Set([
  'to_param', 'as_json', 'call', 'perform', 'change', 'up', 'down',
  'index', 'show', 'new', 'create', 'edit', 'update', 'destroy',
  'initialize', 'to_s', 'to_h', 'inspect', 'each', 'method_missing', 'respond_to_missing?',
])
const REFLECTION = /\b(?:send\(|public_send|constantize|const_get|define_method|method_missing|try\(|delegate\b|alias_method)/

const definitions = []
const suppressed = {conventional: {}, framework_hook: 0, defensive_guard: 0}
for (const file of textFiles) {
  if (!file.endsWith('.rb')) continue
  if (EXCLUDED_ROOTS.some((root) => file.startsWith(root))) continue
  const conventional = CONVENTIONAL_ROOTS.find(([root]) => file.startsWith(root))
  const text = fileText.get(file)
  if (text === undefined) continue
  const hasReflection = REFLECTION.test(text)
  let visibility = 'public'
  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    if (/^\s*(private|protected)\s*(#.*)?$/.test(line)) { visibility = RegExp.$1; continue }
    if (/^\s*public\s*(#.*)?$/.test(line)) { visibility = 'public'; continue }
    const def = line.match(/^\s*def\s+(?:self\.)?([A-Za-z_][A-Za-z0-9_]*[?!=]?)/)
    if (!def) continue
    const name = def[1]
    if (name.endsWith('=')) continue // writer: called by assignment, the census does not see it
    if (FRAMEWORK_HOOKS.has(name)) { suppressed.framework_hook += 1; continue }
    if (conventional) {
      const kind = conventional[1]
      suppressed.conventional[kind] = (suppressed.conventional[kind] ?? 0) + 1
      continue
    }
    definitions.push({name, path: file, line: i + 1, visibility, reflection: hasReflection})
  }
}

// ERB partials: nominal — whoever renders them writes the name (`render "folder/name"`).
for (const file of textFiles) {
  if (!file.endsWith('.erb')) continue
  const base = path.basename(file)
  if (!base.startsWith('_')) continue
  const name = base.replace(/^_/, '').replace(/\..*$/, '')
  definitions.push({name, path: file, line: 1, visibility: 'partial', reflection: false, partial: true})
}

// --- file age (a single git call) ---------------------------------------------------------------
const addedAt = new Map()
{
  const log = git(toplevel, 'log', '--format=%ct', '--name-only', '--diff-filter=A')
  let ts = null
  for (const line of log.split('\n')) {
    if (/^\d+$/.test(line)) { ts = Number(line) * 1000; continue }
    if (line.trim() && ts && !addedAt.has(line.trim())) addedAt.set(line.trim(), ts)
  }
}

// --- coverage -----------------------------------------------------------------------------------
let coverage = null
if (!flags.has('--no-coverage')) {
  const coveragePath = values['--coverage'] ?? path.join(toplevel, 'coverage', '.resultset.json')
  if (existsSync(coveragePath)) coverage = parseResultset(coveragePath)
}

function parseResultset(file) {
  const resultset = JSON.parse(readFileSync(file, 'utf8'))
  const merged = new Map() // path → {lines: number[]|null[], branches: Map(sig → hits)}
  const tracked = new Set()
  let newestTimestamp = 0
  // Several commands coexist (rspec-shard-1, rspec-shard-2, RSpec) and are MERGED BY SUMMING the hits:
  // they are complementary by construction.
  for (const suite of Object.values(resultset)) {
    newestTimestamp = Math.max(newestTimestamp, Number(suite.timestamp ?? 0) * 1000)
    for (const tf of Object.keys(suite.tracked_files ?? {})) tracked.add(tf)
    for (const [absPath, data] of Object.entries(suite.coverage ?? {})) {
      const lines = Array.isArray(data) ? data : (data.lines ?? [])
      const branches = Array.isArray(data) ? {} : (data.branches ?? {})
      let entry = merged.get(absPath)
      if (!entry) { entry = {lines: lines.map(() => null), branches: new Map()}; merged.set(absPath, entry) }
      lines.forEach((hit, idx) => {
        if (hit === null) return
        entry.lines[idx] = (entry.lines[idx] ?? 0) + hit
      })
      for (const [cond, targets] of Object.entries(branches)) {
        for (const [target, hits] of Object.entries(targets)) {
          const key = `${cond}|||${target}`
          entry.branches.set(key, (entry.branches.get(key) ?? 0) + Number(hits))
        }
      }
    }
  }
  // Path renormalization via coverage/workspace.txt when present (the CI shards run in
  // a folder other than this one).
  let workspace = null
  const workspaceFile = path.join(path.dirname(file), 'workspace.txt')
  if (existsSync(workspaceFile)) workspace = readFileSync(workspaceFile, 'utf8').trim()
  // The allowed prefixes: the repo root, the CI workspace, and the symlinked variants (macOS
  // resolves /var to /private/var: git reports one, SimpleCov writes the other).
  const prefixes = new Set([toplevel])
  if (workspace) prefixes.add(workspace)
  for (const prefix of [...prefixes]) {
    if (prefix.startsWith('/private/')) prefixes.add(prefix.slice('/private'.length))
    else prefixes.add(`/private${prefix}`)
  }
  const rel = (absPath) => {
    for (const prefix of prefixes) {
      if (absPath.startsWith(`${prefix}/`)) return absPath.slice(prefix.length + 1)
    }
    return null
  }
  const perFile = new Map()
  for (const [absPath, entry] of merged) {
    const relative = rel(absPath)
    if (relative) perFile.set(relative, entry)
  }
  const trackedRel = new Set([...tracked].map(rel).filter(Boolean))
  return {perFile, tracked: trackedRel, timestamp: newestTimestamp, sourceFile: file}
}

// --- the three coverage usability conditions ----------------------------------------------------
let coverageUsability = null
if (coverage) {
  const ageDays = (Date.now() - coverage.timestamp) / 86_400_000
  let lastRunLine = null
  const lastRunFile = path.join(path.dirname(coverage.sourceFile), '.last_run.json')
  if (existsSync(lastRunFile)) {
    const lastRun = JSON.parse(readFileSync(lastRunFile, 'utf8'))
    lastRunLine = lastRun?.result?.line ?? lastRun?.result?.covered_percent ?? null
  }
  const onDisk = new Set(textFiles)
  const missingOnDisk = [...coverage.perFile.keys()].filter((f) => !onDisk.has(f))
  const conditions = {
    freshness: {age_days: Number(ageDays.toFixed(1)), max: 14, ok: ageDays <= 14},
    run_completeness: {last_run_line: lastRunLine, minimum: MINIMUM_COVERAGE_LINE - 5,
                       ok: lastRunLine !== null && lastRunLine >= MINIMUM_COVERAGE_LINE - 5},
    declared_drift: {files_in_resultset_missing_on_disk: missingOnDisk.length,
                     files_in_resultset: coverage.perFile.size,
                     ok: coverage.perFile.size > 0 && missingOnDisk.length / coverage.perFile.size <= 0.05},
  }
  coverageUsability = {...conditions, usable: conditions.freshness.ok && conditions.run_completeness.ok && conditions.declared_drift.ok}
}

// --- evidence per definition --------------------------------------------------------------------
const DEFENSIVE_BODY = /^\s*(raise\b|fail\b|Rails\.error|logger\.)/
const candidates = []
const observations = []
for (const def of definitions) {
  const entry = tokenCounts.get(def.name)
  const total = entry?.total ?? 0
  const testTotal = entry?.testTotal ?? 0
  // The definition itself counts as ONE occurrence (a partial does not appear in its own file).
  const selfOccurrences = def.partial ? 0 : 1
  const references = Math.max(0, total - selfOccurrences)
  const testReferences = Math.min(references, testTotal)
  let staticEvidence
  if (references === 0) staticEvidence = 'nessun_riferimento'
  else if (references === testReferences) staticEvidence = 'solo_test'
  else staticEvidence = 'riferito'
  if (staticEvidence === 'riferito') continue

  // Coverage of the defining file.
  let coverageState = 'sconosciuta'
  let fileAddedAfterResultset = false
  if (coverage) {
    const entryCov = coverage.perFile.get(def.path)
    const added = addedAt.get(def.path)
    fileAddedAfterResultset = Boolean(added && added > coverage.timestamp)
    if (entryCov) {
      const relevant = entryCov.lines.filter((l) => l !== null)
      const covered = relevant.filter((l) => l > 0)
      coverageState = relevant.length > 0 && covered.length === 0 ? 'zero_percento' : (covered.length === relevant.length ? 'coperto' : 'parziale')
    } else if (fileAddedAfterResultset) {
      coverageState = 'deriva' // the file was BORN after the run: absent ≠ never loaded
    } else if (coverage.tracked.has(def.path)) {
      coverageState = 'mai_caricato'
    }
  }

  const ageMs = addedAt.get(def.path)
  const ageDays = ageMs ? (Date.now() - ageMs) / 86_400_000 : null
  const record = {
    ...def,
    static_evidence: staticEvidence,
    references_total: references,
    references_in_tests: testReferences,
    coverage: coverageState,
    age_days: ageDays === null ? null : Number(ageDays.toFixed(1)),
  }
  // Code born yesterday is not dead code: below the age threshold it stays an observation.
  if (ageDays !== null && ageDays < MAX_AGE_DAYS) observations.push({...record, reason: 'file_recente'})
  else if (def.reflection) observations.push({...record, reason: 'riflessione'})
  else candidates.push(record)
}

// --- branches never taken -----------------------------------------------------------------------
// A zero-hit branch INSIDE executed code (the parent condition has hits) is evidence; the same branch in
// a never-loaded file is not. Defensive guards (raise/fail/Rails.error/logger.) MUST
// stay unexecuted: excluded and counted.
const deadBranches = []
if (coverage) {
  for (const [file, entry] of coverage.perFile) {
    const relevant = entry.lines.filter((l) => l !== null)
    const executed = relevant.some((l) => l > 0)
    if (!executed) continue
    const source = fileText.get(file)?.split('\n') ?? []
    for (const [key, hits] of entry.branches) {
      if (hits > 0) continue
      const [cond, target] = key.split('|||')
      const condMatch = cond.match(/\[:?"?(\w+)"?,\s*\d+,\s*(\d+),/)
      const targetMatch = target.match(/\[:?"?(\w+)"?,\s*\d+,\s*(\d+),\s*(\d+)/)
      if (!targetMatch) continue
      const condLine = condMatch ? Number(condMatch[2]) : null
      const branchLine = Number(targetMatch[2])
      const parentHits = condLine ? (entry.lines[condLine - 1] ?? 0) : 0
      if (!parentHits) continue
      const body = (source[branchLine - 1] ?? '').replace(/^[^A-Za-z]*/, '')
      if (DEFENSIVE_BODY.test(source[branchLine - 1] ?? '') || DEFENSIVE_BODY.test(source[branchLine] ?? '')) {
        suppressed.defensive_guard += 1
        continue
      }
      deadBranches.push({path: file, type: targetMatch[1], line: branchLine,
                        parent_line: condLine, parent_line_hits: parentHits, body_token: body.slice(0, 60)})
    }
  }
}

// --- the six reliability numbers (ALWAYS in the JSON, even without a resultset) -----------------
const reliability = {
  files_tracked: files.length,
  files_scanned: textFiles.length,
  definitions_considered: definitions.length,
  suppressed_total: Object.values(suppressed.conventional).reduce((a, b) => a + b, 0) + suppressed.framework_hook + suppressed.defensive_guard,
  resultset_age_days: coverageUsability ? coverageUsability.freshness.age_days : null,
  resultset_files: coverage ? coverage.perFile.size : null,
}

const inventory = {
  repo: toplevel, head, dirty,
  reliability,
  coverage_usability: coverageUsability,
  suppressed,
  candidates: candidates.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line),
  dead_branches: deadBranches.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line),
  observations: observations.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line),
}

if (flags.has('--json')) {
  process.stdout.write(`${JSON.stringify(inventory, null, 2)}\n`)
} else {
  const out = []
  out.push(`Inventario codice non usato — ${toplevel} @ ${head.slice(0, 8)}${dirty ? ' (DIRTY)' : ''}`)
  out.push(`Affidabilità: ${JSON.stringify(reliability)}`)
  if (coverageUsability) {
    out.push(`Copertura utilizzabile: ${coverageUsability.usable} (freshness ${coverageUsability.freshness.ok}, run ${coverageUsability.run_completeness.ok}, drift ${coverageUsability.declared_drift.ok})`)
  } else {
    out.push('Copertura: nessun resultset — resta il solo censimento (tetto: Ipotesi)')
  }
  out.push(`Candidati: ${candidates.length} · Rami mai presi: ${deadBranches.length} · Osservazioni: ${observations.length}`)
  out.push(`Soppressi: ${JSON.stringify(suppressed)}`)
  for (const c of inventory.candidates.slice(0, 50)) {
    out.push(` - ${c.path}:${c.line} ${c.name} [${c.static_evidence}, cov=${c.coverage}, refs=${c.references_total}]`)
  }
  process.stdout.write(`${out.join('\n')}\n`)
}
