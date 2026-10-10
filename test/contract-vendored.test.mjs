// contract-vendored.test.mjs — CYSK-33.
//
// The skills knew the contract by hearsay: the final states were copied by hand into
// `skill-result-contract.test.mjs` and the clarification marker rules were copied
// from the automator. A hand copy notices nothing: the contract changes upstream and everything here stays
// green, until a delivery is rejected in production with a value the server no longer
// allows.
//
// From here on the contract is a VENDORED BUNDLE — the same bytes as the canonical one
// (`closeyourit-docs/contracts/`), pinned by a `LOCK.json` — and the tests read it instead of
// remembering it. This file is the node twin of the automator's `contract-agent-result.test.ts`:
// it verifies that the copy is INTACT and PINNED, i.e. that it is worth reading.
//
// What CANNOT be verified from here, and why no fake always-passing check was written: that the
// pinned commit is still the canonical one's latest. That requires reading closeyourit-docs, which
// is private, and this repository has no credential to do so today (`test/contracts/README.md`).
import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readdirSync, readFileSync} from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const CONTRACTS = path.join(ROOT, 'test', 'contracts')

// The vendored bundles. One more here = one more copy to keep alive.
//
// `agent-result` comes in TWO versions because the phases emit two: triage and the closers speak v1,
// plan and autopilot declare `contract_version: 2`. Vendoring only v1 left out of the
// guardrail the states that exist only there — `planner_result.already-done` — i.e. exactly those
// no other test could see drift.
//
// The LOCK name follows the canonical one: `LOCK.json` for the current contract version,
// `LOCK.v<N>.json` for the others.
const BUNDLES = [
  {contract: 'agent-result', version: 'v1', lock: 'LOCK.json'},
  {contract: 'agent-result', version: 'v2', lock: 'LOCK.v2.json'},
  {contract: 'agent-clarification', version: 'v1', lock: 'LOCK.json'},
]

const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex')

/** The bundle files, as relative paths with the same `./` prefix as the canonical SHA256SUMS. */
function bundleFiles(dir, prefix = '') {
  const found = []
  for (const entry of readdirSync(dir, {withFileTypes: true})) {
    const relative = prefix === '' ? entry.name : `${prefix}/${entry.name}`
    if (entry.isDirectory()) found.push(...bundleFiles(path.join(dir, entry.name), relative))
    else if (entry.name !== 'SHA256SUMS') found.push(`./${relative}`)
  }
  return found
}

for (const {contract, version, lock: lockName} of BUNDLES) {
  const root = path.join(CONTRACTS, contract)
  const bundle = path.join(root, version)

  test(`${contract}/${version}: the LOCK declares origin and version`, () => {
    const lock = JSON.parse(readFileSync(path.join(root, lockName), 'utf8'))

    assert.equal(lock.contract, `${contract}/${version}`)
    assert.equal(lock.repository, 'https://github.com/bussolabs/closeyourit-docs')
    // An empty `commit` means «patched ahead of time, origin not pinned»: a state the
    // canonical one allows only as transitional, and it must not sneak in here.
    assert.match(
      String(lock.commit ?? ''),
      /^[0-9a-f]{7,40}$/,
      'LOCK.commit is not a commit hash: the copy is pinned to nothing and nobody can trace what was copied',
    )
  })

  test(`${contract}/${version}: the LOCK digest matches the copied SHA256SUMS`, () => {
    const lock = JSON.parse(readFileSync(path.join(root, lockName), 'utf8'))
    const sums = readFileSync(path.join(bundle, 'SHA256SUMS'))

    assert.equal(
      sha256(sums),
      lock.sha256sums,
      'the copied SHA256SUMS is not the one declared in the LOCK: the copy is stale or was edited by hand',
    )
  })

  test(`${contract}/${version}: every copied file has the declared checksum`, () => {
    const lines = readFileSync(path.join(bundle, 'SHA256SUMS'), 'utf8').split('\n').filter((line) => line.trim() !== '')
    assert.ok(lines.length > 0, 'empty SHA256SUMS: it verifies nothing')

    for (const line of lines) {
      const separator = line.indexOf('  ./')
      assert.ok(separator > 0, `unrecognized line in SHA256SUMS: ${line}`)
      const expected = line.slice(0, separator)
      const relative = line.slice(separator + '  ./'.length)
      assert.equal(sha256(readFileSync(path.join(bundle, relative))), expected, `${relative} does not match the declared checksum`)
    }
  })

  // The check above walks the LINES: a file added and not listed would go unseen — it enters
  // the copy, not the digest, and the pin keeps claiming to be valid. It is the same guard the
  // canonical verifier enforces and the automator's twin has (CYRA-598).
  //
  // The ORDER is deliberately not verified: the canonical file is generated with a system `sort`, which
  // depends on the machine's locale — asserting it would give false reds.
  test(`${contract}/${version}: SHA256SUMS lists exactly the copied files`, () => {
    const listed = readFileSync(path.join(bundle, 'SHA256SUMS'), 'utf8')
      .split('\n')
      .filter((line) => line.trim() !== '')
      .map((line) => line.slice(line.indexOf('  ') + 2))

    assert.deepEqual([...listed].sort(), bundleFiles(bundle).sort())
  })
}
