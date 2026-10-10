import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync, readFileSync, readdirSync, statSync} from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SKIP = new Set(['.git', 'node_modules', '__pycache__', 'dist', '.superpowers'])
const TEXT = /\.(md|py|sh|js|mjs|json|txt|ya?ml|toml)$/

function* files(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue
    const p = path.join(dir, name)
    if (statSync(p).isDirectory()) yield* files(p)
    else if (TEXT.test(name)) yield p
  }
}

function lines(file) {
  return readFileSync(file, 'utf8').split('\n').map((text, i) => ({text, where: `${path.relative(ROOT, file)}:${i + 1}`}))
}

const NO_HOME = /\/Users\/|(?<![\w$}])\/home\/[A-Za-z][\w-]*\/|[A-Za-z]:\\+Users/
const NO_INSTALL_PATH = /~\/\.(claude|codex|agents)\b|\$HOME\/\.(claude|codex|agents)\b/
const IPV4 = /\b(\d{1,3}\.){3}\d{1,3}\b/g
const ALLOWED_IPS = [[127, 0, 0, 1], [0, 0, 0, 0]].map((octets) => octets.join('.')) // loopback and any-address
const THIS_FILE = path.relative(ROOT, fileURLToPath(import.meta.url))

test('no file carries an absolute home path', () => {
  for (const file of files(ROOT)) {
    if (path.relative(ROOT, file) === THIS_FILE) continue
    for (const {text, where} of lines(file)) {
      if (/assertNotIn\(/.test(text)) continue // a test that forbids the path names it
      assert.doesNotMatch(text, NO_HOME, where)
    }
  }
})

test('no file names an agent install path', () => {
  for (const file of files(ROOT)) {
    if (path.relative(ROOT, file) === THIS_FILE) continue
    for (const {text, where} of lines(file)) assert.doesNotMatch(text, NO_INSTALL_PATH, where)
  }
})

test('no IPv4 literal other than loopback and any-address', () => {
  for (const file of files(ROOT)) {
    for (const {text, where} of lines(file)) {
      for (const ip of text.match(IPV4) ?? []) {
        assert.ok(ALLOWED_IPS.includes(ip), `${where}: ${ip}`)
      }
    }
  }
})

test('workflows use no self-hosted runner and pin every action to a commit', () => {
  const dir = path.join(ROOT, '.github')
  if (!existsSync(dir)) return
  for (const file of files(dir)) {
    for (const {text, where} of lines(file)) {
      assert.doesNotMatch(text, /self-hosted/, where)
      const uses = text.match(/^\s*(?:-\s*)?uses:\s*(\S+)/)
      if (uses && file.includes(`${path.sep}workflows${path.sep}`)) {
        assert.match(uses[1], /^[\w.-]+\/[\w.-]+(\/[\w./-]+)?@[0-9a-f]{40}$/, where)
      }
    }
  }
})
