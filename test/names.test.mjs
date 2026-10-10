import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync, readdirSync} from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

test('every SKILL.md frontmatter name is its folder name', () => {
  for (const name of readdirSync(path.join(ROOT, 'skills'))) {
    if (name === 'shared') continue
    const head = readFileSync(path.join(ROOT, 'skills', name, 'SKILL.md'), 'utf8')
    assert.match(head, new RegExp(`^name: ${name}$`, 'm'), name)
  }
})
