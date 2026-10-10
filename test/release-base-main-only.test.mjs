// release-base-main-only.test.mjs — CYSK-40.
//
// Both release scripts took any `--base`: the staging merge and the production tag could land on a
// branch nobody reviews. The main line is `main` and nothing else: another name stops the script
// before it reads anything from origin.
import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync, rmSync} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SHA = 'a'.repeat(40)

// An empty directory, never this repository: the guard must answer before any fetch, and if it does
// not, the script must find no origin to talk to.
const EMPTY = mkdtempSync(path.join(os.tmpdir(), 'cysk40-base-'))
test.after(() => rmSync(EMPTY, {recursive: true, force: true}))

const SCRIPTS = [
  {
    name: 'tickets-release-staging',
    file: path.join(ROOT, 'skills/tickets-release-staging/scripts/release.sh'),
    args: ['--ticket', 'CYSK-40', '--branch', 'ticket/CYSK-40', '--project', 'CYSK', '--tag', 'v1.0.0-beta.1', '--head-sha', SHA],
  },
  {
    name: 'tickets-release-production',
    file: path.join(ROOT, 'skills/tickets-release-production/scripts/release.sh'),
    args: ['--ticket', 'CYSK-40', '--project', 'CYSK', '--tag', 'v1.0.0', '--sha', SHA],
  },
]

for (const {name, file, args} of SCRIPTS) {
  test(`${name}: a base other than main is refused with a clear reason`, () => {
    for (const base of ['develop', 'Main', 'refs/heads/main']) {
      const run = spawnSync('bash', [file, ...args, '--cwd', EMPTY, '--base', base], {encoding: 'utf8'})
      assert.equal(run.status, 2, `--base ${base} was accepted (exit ${run.status}): ${run.stderr}`)
      assert.match(run.stderr, /--base/u, 'the reason does not name the flag')
      assert.match(run.stderr, /\bmain\b/u, 'the reason does not say which base is allowed')
    }
  })
}
