import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync, existsSync, readdirSync} from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8')
const json = (p) => JSON.parse(read(p))
const catalog = json('catalog.json').skills

const topChangelogVersion = () => read('CHANGELOG.md').match(/^## \[(\d+\.\d+\.\d+)\]/m)?.[1]

test('both manifests name the plugin cyi with the same version as the changelog', () => {
  const claude = json('.claude-plugin/plugin.json')
  const codex = json('.codex-plugin/plugin.json')
  assert.equal(claude.name, 'cyi')
  assert.equal(codex.name, 'cyi')
  assert.equal(claude.version, codex.version)
  assert.equal(claude.version, topChangelogVersion())
  assert.equal(codex.skills, './skills/')
})

test('both marketplaces offer the plugin from the repo root', () => {
  const claude = json('.claude-plugin/marketplace.json')
  assert.deepEqual(claude.plugins.map((p) => [p.name, p.source]), [['cyi', './']])
  const codex = json('.agents/plugins/marketplace.json')
  assert.deepEqual(codex.plugins.map((p) => [p.name, p.source.path]), [['cyi', './']])
})

test('skills/ holds exactly the catalog', () => {
  const folders = existsSync(path.join(ROOT, 'skills'))
    ? readdirSync(path.join(ROOT, 'skills'), {withFileTypes: true}).filter((d) => d.isDirectory()).map((d) => d.name).filter((n) => n !== 'shared').sort()
    : []
  assert.deepEqual(folders, catalog.map((s) => s.name).sort())
})

test('manual-only skills are manual for both agents, the others for neither', () => {
  for (const {name, manual} of catalog) {
    const skill = read(`skills/${name}/SKILL.md`)
    const yamlPath = `skills/${name}/agents/openai.yaml`
    const codexManual = existsSync(path.join(ROOT, yamlPath)) && /allow_implicit_invocation:\s*false/.test(read(yamlPath))
    assert.equal(/^disable-model-invocation:\s*true$/m.test(skill), manual, `${name}: Claude`)
    assert.equal(codexManual, manual, `${name}: Codex`)
  }
})

test('the README lists every skill', () => {
  const readme = read('README.md')
  for (const {name} of catalog) assert.match(readme, new RegExp('`cyi:' + name + '`'), name)
})
