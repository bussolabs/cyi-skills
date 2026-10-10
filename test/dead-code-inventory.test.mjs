// dead-code-inventory.test.mjs — CYSK-28.
//
// The properties that hold up the unused-code map. The most important is the second: a
// method referenced only from an .erb is NOT a candidate — it is what keeps the whole helper
// family alive (and what a scan of .rb files only would get wrong wholesale).
import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SCRIPT = path.join(ROOT, 'skills/code-deadcode-find/scripts/dead_code_inventory.mjs')

function makeRepo(files, {commitDate} = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'dead-code-'))
  execFileSync('git', ['init', '-q', '-b', 'main'], {cwd: dir})
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, rel)), {recursive: true})
    writeFileSync(path.join(dir, rel), content)
  }
  execFileSync('git', ['add', '.'], {cwd: dir})
  const env = {...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t'}
  if (commitDate) { env.GIT_AUTHOR_DATE = commitDate; env.GIT_COMMITTER_DATE = commitDate }
  execFileSync('git', ['commit', '-qm', 'base'], {cwd: dir, env})
  return dir
}

// Old date: freshly born files are OBSERVATIONS, not candidates, and these tests want candidates.
const OLD = '2020-01-01T00:00:00Z'

function run(dir, ...extra) {
  const stdout = execFileSync('node', [SCRIPT, dir, '--json', ...extra], {encoding: 'utf8'})
  return JSON.parse(stdout)
}

function cleanup(dir) { rmSync(dir, {recursive: true, force: true}) }

test('1. a private method never referenced is a candidate', () => {
  const dir = makeRepo({'app/services/pricing.rb': 'class Pricing\n  private\n  def orphaned_discount\n  end\nend\n'}, {commitDate: OLD})
  try {
    const out = run(dir, '--no-coverage')
    const found = out.candidates.find((c) => c.name === 'orphaned_discount')
    assert.ok(found, 'orphaned_discount must be a candidate')
    assert.equal(found.static_evidence, 'nessun_riferimento')
  } finally { cleanup(dir) }
})

test('2. a method referenced only from an .erb is NOT a candidate: the property that holds up helpers', () => {
  const dir = makeRepo({
    'app/helpers/sites_helper.rb': 'module SitesHelper\n  def hero_badge\n  end\nend\n',
    'app/views/sites/show.html.erb': '<%= hero_badge %>\n',
  }, {commitDate: OLD})
  try {
    const out = run(dir, '--no-coverage')
    assert.ok(!out.candidates.some((c) => c.name === 'hero_badge'))
  } finally { cleanup(dir) }
})

test('3. referenced only from a spec → solo_test, not nessun_riferimento', () => {
  const dir = makeRepo({
    'app/services/legacy.rb': 'class Legacy\n  def only_spec_calls_me\n  end\nend\n',
    'spec/services/legacy_spec.rb': 'describe Legacy do\n it { subject.only_spec_calls_me }\nend\n',
  }, {commitDate: OLD})
  try {
    const out = run(dir, '--no-coverage')
    const found = out.candidates.find((c) => c.name === 'only_spec_calls_me')
    assert.ok(found)
    assert.equal(found.static_evidence, 'solo_test')
  } finally { cleanup(dir) }
})

test('4. a controller never produces a static candidate; a migration never appears', () => {
  const dir = makeRepo({
    'app/controllers/ghost_controller.rb': 'class GhostController\n  def phantom_action\n  end\nend\n',
    'db/migrate/20200101000000_add_stuff.rb': 'class AddStuff\n  def obsolete_helper\n  end\nend\n',
  }, {commitDate: OLD})
  try {
    const out = run(dir, '--no-coverage')
    assert.ok(!out.candidates.some((c) => c.path.startsWith('app/controllers/')))
    assert.ok(!out.candidates.some((c) => c.path.startsWith('db/migrate/')))
    assert.ok((out.suppressed.conventional.controller ?? 0) >= 1, 'the controller must be COUNTED among the suppressed')
    // The migration does not even appear among the suppressed: it is applied history, not callable code.
    assert.ok(!Object.keys(out.suppressed.conventional).includes('migration'))
  } finally { cleanup(dir) }
})

test('5. to_param and the RESTful actions never appear', () => {
  const dir = makeRepo({
    'app/models/widget.rb': 'class Widget\n  def to_param\n  end\n  def show\n  end\nend\n',
  }, {commitDate: OLD})
  try {
    const out = run(dir, '--no-coverage')
    assert.ok(!out.candidates.some((c) => c.name === 'to_param' || c.name === 'show'))
    assert.ok(out.suppressed.framework_hook >= 2)
  } finally { cleanup(dir) }
})

test('6. a file missing from the resultset but added AFTER the timestamp → deriva, not mai_caricato', () => {
  const dir = makeRepo({
    'app/services/fresh.rb': 'class Fresh\n  def unseen_method\n  end\nend\n',
  }) // commit NOW, resultset dated yesterday
  try {
    const resultset = {RSpec: {coverage: {}, tracked_files: {[`${dir}/app/services/fresh.rb`]: null},
                              timestamp: Math.floor(Date.now() / 1000) - 86_400}}
    mkdirSync(path.join(dir, 'coverage'), {recursive: true})
    writeFileSync(path.join(dir, 'coverage/.resultset.json'), JSON.stringify(resultset))
    const out = run(dir, '--max-age-days', '0')
    const found = [...out.candidates, ...out.observations].find((c) => c.name === 'unseen_method')
    assert.ok(found)
    assert.equal(found.coverage, 'deriva')
  } finally { cleanup(dir) }
})

test('7. the six reliability numbers are there even without a resultset', () => {
  const dir = makeRepo({'app/services/x.rb': 'class X\n  def y\n  end\nend\n'}, {commitDate: OLD})
  try {
    const out = run(dir, '--no-coverage')
    const keys = Object.keys(out.reliability)
    assert.equal(keys.length, 6)
    assert.ok(keys.includes('files_tracked') && keys.includes('suppressed_total'))
  } finally { cleanup(dir) }
})

test('8. an else at 0 with an executed condition is a dead branch; in a never-loaded file it is NOT', () => {
  const executed = 'def pick(x)\n  if x\n    :a\n  else\n    :b\n  end\nend\n'
  const dir = makeRepo({
    'app/services/hot.rb': executed,
    'app/services/cold.rb': executed,
  }, {commitDate: OLD})
  try {
    const branch = (line) => ({
      [`[:if, 0, 2, 2, 6, 5]`]: {'[:then, 1, 3, 4, 3, 6]': 5, '[:else, 2, 5, 4, 5, 6]': 0},
    })
    const resultset = {RSpec: {timestamp: Math.floor(Date.now() / 1000),
      coverage: {
        [`${dir}/app/services/hot.rb`]: {lines: [5, 5, 5, null, 0, null, null], branches: branch()},
        [`${dir}/app/services/cold.rb`]: {lines: [0, 0, 0, null, 0, null, null], branches: branch()},
      }}}
    mkdirSync(path.join(dir, 'coverage'), {recursive: true})
    writeFileSync(path.join(dir, 'coverage/.resultset.json'), JSON.stringify(resultset))
    const out = run(dir)
    assert.ok(out.dead_branches.some((b) => b.path === 'app/services/hot.rb'), 'the branch in the executed file is evidence')
    assert.ok(!out.dead_branches.some((b) => b.path === 'app/services/cold.rb'), 'in the never-executed file it is not')
  } finally { cleanup(dir) }
})

test('9. multiple commands are summed', () => {
  const dir = makeRepo({'app/services/split.rb': 'def split_work\nend\n'}, {commitDate: OLD})
  try {
    const file = `${dir}/app/services/split.rb`
    const resultset = {
      'rspec-shard-1': {timestamp: Math.floor(Date.now() / 1000), coverage: {[file]: {lines: [3, null], branches: {}}}},
      'rspec-shard-2': {timestamp: Math.floor(Date.now() / 1000), coverage: {[file]: {lines: [0, null], branches: {}}}},
    }
    mkdirSync(path.join(dir, 'coverage'), {recursive: true})
    writeFileSync(path.join(dir, 'coverage/.resultset.json'), JSON.stringify(resultset))
    const out = run(dir)
    const found = out.candidates.find((c) => c.name === 'split_work')
    assert.ok(found)
    assert.notEqual(found.coverage, 'zero_percento', 'one shard ran it: the sum must see it')
  } finally { cleanup(dir) }
})

test('10. the scanner cannot write', () => {
  const source = readFileSync(SCRIPT, 'utf8')
  for (const forbidden of ['writeFile', 'rmSync(', 'unlink', 'mkdir', 'appendFile', "'commit'", '"commit"']) {
    assert.ok(!source.includes(forbidden), `the scanner must not contain ${forbidden}`)
  }
})

test('11. on a linked worktree the scanner stops; *-worktrees never appear', () => {
  const dir = makeRepo({'app/services/x.rb': 'class X\n  def solo\n  end\nend\n'}, {commitDate: OLD})
  const wt = path.join(os.tmpdir(), `dead-code-wt-${Date.now()}`)
  try {
    execFileSync('git', ['worktree', 'add', '-q', wt, '-b', 'other'], {cwd: dir})
    assert.throws(() => run(wt, '--no-coverage'), /status 3|worktree/i)
    const out = run(dir, '--no-coverage')
    assert.ok(!JSON.stringify(out.candidates).includes('-worktrees/'))
  } finally {
    execFileSync('git', ['worktree', 'remove', '--force', wt], {cwd: dir})
    cleanup(dir)
  }
})
