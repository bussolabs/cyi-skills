import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync, readdirSync, statSync} from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OLD = /closeyourit-skills:|closeyourit-analysis:|\bcloseyourit-(autopilot|triage|release|ci-analyzer|bug-hunter|planning|idea-scout|deep-audit|seo-auditor|geo-auditor|kb-init|kb-inbox|kb-consolida|init|mappa)\b|`closeyourit`|\$closeyourit(?![-\w])|\/closeyourit(?![-\w])/

function* files(dir) {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name)
    if (statSync(p).isDirectory()) yield* files(p)
    else if (/\.(md|py|sh|js|mjs|json|txt|ya?ml)$/.test(name)) yield p
  }
}

test('no skill refers to another by its old name', () => {
  for (const file of files(path.join(ROOT, 'skills'))) {
    readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
      assert.doesNotMatch(line, OLD, `${path.relative(ROOT, file)}:${i + 1}`)
    })
  }
})

test('every SKILL.md frontmatter name is its folder name', () => {
  for (const name of readdirSync(path.join(ROOT, 'skills'))) {
    if (name === 'shared') continue
    const head = readFileSync(path.join(ROOT, 'skills', name, 'SKILL.md'), 'utf8')
    assert.match(head, new RegExp(`^name: ${name}$`, 'm'), name)
  }
})
