import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (rel) => readFileSync(path.join(ROOT, 'skills/tickets-autopilot', rel), 'utf8')

test('autopilot default work dir is the same in the driver and in timings.js', () => {
  const driver = read('scripts/ticket-driver.sh').match(/AUTOPILOT_WORKDIR:-\/tmp\/([\w-]+)\}/)[1]
  const timings = read('scripts/timings.js')
  const names = [...timings.matchAll(/"(cyi[^"/]*autopilot)"/g)].map((m) => m[1])
  assert.equal(names.length, 2)
  for (const name of names) assert.equal(name, driver)
  assert.match(read('references/configurazione.md'), new RegExp(`/tmp\\}/${driver}"`))
})
