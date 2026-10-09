#!/usr/bin/env node
// Usage: node scripts/apply-renames.mjs <dir>
// Rewrites old skill references in place, using scripts/rename-map.json.
import {readFileSync, writeFileSync, readdirSync, statSync, existsSync} from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const map = JSON.parse(readFileSync(path.join(HERE, 'rename-map.json'), 'utf8'))

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// The bare "closeyourit" skill name is matched only in these forms; the product
// name, the cyi CLI, @bussolabs/closeyourit-cli and CLOSEYOURIT_* stay untouched.
const BARE = map['closeyourit']
const bareRules = [
  [/`closeyourit`/g, `\`${BARE}\``],
  [/\/closeyourit(?![-\w])/g, `/${BARE}`],
  [/\$closeyourit(?![-\w])/g, `$${BARE}`],
]

// Longest key first so "closeyourit-skills:triage" wins over any shorter prefix.
const rules = Object.entries(map)
  .filter(([key]) => key !== 'closeyourit')
  .sort((a, b) => b[0].length - a[0].length)
  .map(([key, value]) => [new RegExp(escape(key) + (key.endsWith('/') ? '' : '(?![A-Za-z0-9_-])'), 'g'), value])

export function* files(dir) {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name)
    if (statSync(p).isDirectory()) yield* files(p)
    else if (/\.(md|py|sh|js|mjs|json|txt|ya?ml)$/.test(name)) yield p
  }
}

export function rewrite(text) {
  for (const [re, value] of rules) text = text.replace(re, () => value)
  for (const [re, value] of bareRules) text = text.replace(re, () => value)
  return text
}

const root = path.resolve(process.argv[2] ?? '')
if (!process.argv[2] || !existsSync(root)) {
  console.error('usage: apply-renames.mjs <dir>')
  process.exit(1)
}

for (const file of files(root)) {
  const before = readFileSync(file, 'utf8')
  let after = rewrite(before)
  const parts = path.relative(root, file).split(path.sep)
  const skill = parts.length >= 2 ? parts[0] : null
  if (skill && parts.length === 2 && parts[1] === 'SKILL.md') {
    after = after.replace(/^name: .*$/m, `name: ${skill}`)
  }
  if (skill && parts.join('/') === `${skill}/agents/openai.yaml`) {
    after = after.replace(/^(\s*default_prompt: ".*?)\$[\w:-]+/m, `$1$$${'cyi:' + skill}`)
  }
  if (after !== before) writeFileSync(file, after)
}
