import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {chmodSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DELIVER = path.join(ROOT, 'skills/tickets-implement/scripts/deliver.sh')
const SHA = 'a'.repeat(40)

function executable(file, body) {
  writeFileSync(file, `#!/bin/sh\n${body}\n`)
  chmodSync(file, 0o755)
}

function scenario(existingReady) {
  const root = mkdtempSync(path.join(tmpdir(), 'cyi-deliver-draft-'))
  const bin = path.join(root, 'bin')
  const work = path.join(root, 'work')
  execFileSync('mkdir', ['-p', bin, work])
  const log = path.join(root, 'commands.log')
  const body = path.join(work, 'pr-body.md')
  writeFileSync(body, '## Riepilogo\nTest\n## Test\nok\n## Rischi\nnessuno\n')

  executable(path.join(bin, 'git'), [
    'echo "git $*" >> "$COMMAND_LOG"',
    'case "$*" in',
    `  *"rev-parse HEAD"*) echo "${SHA}" ;;`,
    'esac',
  ].join('\n'))
  executable(path.join(bin, 'cyi'), [
    'echo "cyi $*" >> "$COMMAND_LOG"',
    'case "$*" in',
    '  "tickets show"*) echo \'{"data":{"title":"Gate remoto"}}\' ;;',
    '  "tickets comments"*) echo \'{"data":[]}\' ;;',
    'esac',
  ].join('\n'))
  executable(path.join(bin, 'gh'), [
    'echo "gh $*" >> "$COMMAND_LOG"',
    'case "$*" in',
    `  "pr list"*) if [ "$EXISTING_READY" = "1" ]; then echo "https://github.com/bussolabs/repo/pull/9"; fi ;;`,
    '  "pr create"*) echo "https://github.com/bussolabs/repo/pull/9" ;;',
    '  *"--json isDraft"*) echo false ;;',
    `  *"--json url,headRefName,headRefOid,isDraft"*) echo '{"url":"https://github.com/bussolabs/repo/pull/9","headRefName":"ticket/CYAU-181","headRefOid":"${SHA}","isDraft":true}' ;;`,
    'esac',
  ].join('\n'))

  const stdout = execFileSync('bash', [
    DELIVER, '--ticket', 'CYAU-181', '--branch', 'ticket/CYAU-181', '--project', 'CYAU',
    '--gate-passed', '--body-file', body, '--cwd', work,
  ], {
    encoding: 'utf8', cwd: work,
    env: {
      ...process.env, PATH: `${bin}:${process.env.PATH}`, COMMAND_LOG: log,
      EXISTING_READY: existingReady ? '1' : '0',
    },
  })
  return {result: JSON.parse(stdout), commands: readFileSync(log, 'utf8')}
}

test('a new delivery creates a draft PR and attests branch + SHA', () => {
  const {result, commands} = scenario(false)
  assert.match(commands, /gh pr create --draft /)
  assert.doesNotMatch(commands, /gh pr ready /)
  assert.equal(result.draft, true)
  assert.equal(result.headSha, SHA)
})

test('an open but ready PR is returned to draft before the result', () => {
  const {result, commands} = scenario(true)
  assert.match(commands, /gh pr ready https:\/\/github\.com\/bussolabs\/repo\/pull\/9 --undo/)
  assert.equal(result.prCreated, false)
  assert.equal(result.draft, true)
})
