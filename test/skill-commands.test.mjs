// skill-commands.test.mjs — every command written in the skills must be RUNNABLE under the guardrails.
//
// The automator's guardrails (assets/guardrails/hooks/guard-branch-push.mjs) refuse fail-closed
// ANY Bash command containing expansions or globs, and every Git command other than a minimal
// read or the push to the ticket branch. A skill documenting a command outside these rules
// is not a style defect: that step is not executed, and the session ends without delivering.
//
// The two regexes below are COPIED from the hook. If they change over there, this test must be realigned —
// and that is exactly the point: the contract is single and verified, not left to memory.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync, readdirSync, statSync} from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SKILLS_DIR = path.join(ROOT, 'skills')

// This repo also holds skills that were never part of the ticket flow; these guardrails cover the flow skills only.
const FLOW_SKILLS = new Set(['tickets-triage', 'tickets-plan', 'tickets-implement', 'tickets-release-staging', 'tickets-release-production', 'code-deadcode-find', 'shared'])

// guard-branch-push.mjs:7 — forbidden in ANY segment of ANY command.
const DYNAMIC_SHELL_SYNTAX = /[$`*?[\]{}~]/u
// guard-branch-push.mjs:6,12,13 — what is recognized as a Git command and what is allowed.
const IS_GIT_OR_PUSH = /(?:^|[\s/])git\b|\bpush\b/i
const SAFE_PUSH = /^git\s+push(?:\s+(?:-u|--set-upstream))?\s+origin\s+ticket\/[A-Za-z0-9][A-Za-z0-9._/-]*\s*$/i
const SAFE_GIT_READ = /^git\s+(?:status|rev-parse\s+(?:HEAD|--show-toplevel))\s*$/i

/** Every command line inside the ```bash / ```sh blocks of a markdown file. */
function bashLines(markdown) {
  const lines = markdown.split('\n')
  const out = []
  let inBlock = false
  let continued = ''
  for (const [index, line] of lines.entries()) {
    const fence = line.trim().match(/^```+\s*(\w+)?/)
    if (fence) {
      inBlock = fence[1] === 'bash' || fence[1] === 'sh' ? true : false
      continue
    }
    if (!inBlock) continue
    const text = line.trim()
    if (text === '' || text.startsWith('#')) continue
    // A `\` continuation is part of the same command: it is evaluated whole, as the hook does.
    if (text.endsWith('\\')) {
      continued += `${text.slice(0, -1).trim()} `
      continue
    }
    out.push({command: (continued + text).trim(), line: index + 1})
    continued = ''
  }
  return out
}

/** The markdown files of every skill: SKILL.md, references/ and shared/. They are the text the model imitates. */
function skillMarkdown() {
  const files = []
  for (const skill of readdirSync(SKILLS_DIR)) {
    if (!FLOW_SKILLS.has(skill)) continue
    const dir = path.join(SKILLS_DIR, skill)
    if (!statSync(dir).isDirectory()) continue
    files.push(path.join(dir, 'SKILL.md'))
    // `shared/` is not a skill (it is not in plugin.json and has no SKILL.md) but its markdown files
    // document commands like all the others: without this branch a command outside the guardrails
    // written there would go unseen until a silent run in production.
    const extra = skill === 'shared' ? dir : path.join(dir, 'references')
    try {
      for (const name of readdirSync(extra)) {
        if (name.endsWith('.md')) files.push(path.join(extra, name))
      }
    } catch {
      // a skill without references is legitimate
    }
  }
  return files.filter((file) => {
    try {
      return statSync(file).isFile()
    } catch {
      return false
    }
  })
}

const documented = skillMarkdown().flatMap((file) =>
  bashLines(readFileSync(file, 'utf8')).map((entry) => ({...entry, file: path.relative(ROOT, file)})),
)

test('there are documented commands to verify', () => {
  // Without this assertion a scanning error would turn the whole file green on nothing.
  assert.ok(documented.length >= 8, `only ${documented.length} commands found in the skills`)
})

test('no documented command uses expansions, substitution or globs', () => {
  const offending = documented.filter(({command}) => DYNAMIC_SHELL_SYNTAX.test(command))
  assert.deepEqual(
    offending.map(({file, line, command}) => `${file}:${line} ${command}`),
    [],
    'the guardrails refuse these commands: rewrite them in literal form',
  )
})

test('every documented Git command is allowed by the guardrail', () => {
  const offending = documented.filter(({command}) =>
    IS_GIT_OR_PUSH.test(command) && !SAFE_PUSH.test(command) && !SAFE_GIT_READ.test(command))
  assert.deepEqual(
    offending.map(({file, line, command}) => `${file}:${line} ${command}`),
    [],
    'allowed only: git status, git rev-parse HEAD, git rev-parse --show-toplevel, git push origin ticket/…',
  )
})

test('no skill instructs composing paths from the SKILL.md path', () => {
  // The old form (`SKILL_DIR="<dir of this SKILL.md>"`) is exactly what produces commands with
  // expansions: if it comes back in a markdown file, the commands become unrunnable again even if the
  // example lines stay literal.
  const offending = skillMarkdown().filter((file) => /SKILL_DIR/.test(readFileSync(file, 'utf8')))
  assert.deepEqual(offending.map((file) => path.relative(ROOT, file)), [])
})
