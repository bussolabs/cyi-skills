// closer-production-release-cwd.test.mjs — the documented release command must name its checkout.
//
// The agent host's guardrail lets release.sh run only when `--cwd` equals the checkout the host gave this
// phase: release.sh would default to the current directory, but the guardrail reads the command, not
// the shell. The skill showed the command without `--cwd`, the agent typed it exactly, and every
// production release was refused ("production release outside its authorized ticket or checkout").
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SKILL = readFileSync(path.join(ROOT, 'skills/tickets-release-production/SKILL.md'), 'utf8')

test('every documented release.sh command passes the checkout with --cwd', () => {
  const commands = SKILL.split('\n').filter((line) => /scripts\/release\.sh\s/.test(line) && /^\s*bash\s/.test(line))
  assert.ok(commands.length > 0, 'the skill documents no release.sh command')
  for (const command of commands) assert.match(command, /\s--cwd\s+WORKTREE(\s|$)/, command.trim())
})

test('the WORKTREE placeholder is explained where the examples are introduced', () => {
  assert.match(SKILL, /`WORKTREE` for the/)
})
