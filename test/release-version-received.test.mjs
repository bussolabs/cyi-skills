// release-version-received.test.mjs — CYRA-621.
//
// The version number used to be chosen by the session: it read the latest tag, looked at what was new and
// decided which digit to move. Two runs of the same project started close together read the
// same «latest number» and chose the same name; the second found out when publishing, i.e. with the
// merge into `main` already done. Now the server assigns the number before the phase starts and it arrives
// in the trusted part of the instruction.
//
// The two halves of the contract live in different repositories: the section title is written by
// the automator (`composeRelease` in `ticket-preflight.ts`), the instructions look for it here. A test
// cannot see the other repository, so each of the two pins the same string on its own side: if
// one changes alone, this test turns red instead of a session looking for a section that
// no longer exists and telling nobody.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const TITLE = '# Numero di versione (deciso, non da scegliere)'
const FILES = [
  'skills/tickets-release-staging/SKILL.md',
  'skills/tickets-release-staging/references/release.md',
  'skills/tickets-release-production/SKILL.md',
  'skills/tickets-release-production/references/release.md',
]

const read = (relative) => readFileSync(path.join(ROOT, relative), 'utf8')

test('the release instructions name the trusted section the number comes from', () => {
  const missing = FILES.filter((file) => !read(file).includes(TITLE))
  assert.deepStrictEqual(missing, [], `without the exact title the session does not know where to look: ${missing}`)
})

// The defect is not that a new instruction is missing: it is that an old one remains. A line still saying
// «choose the next SemVer» competes with the one saying «use this», and the reader has
// no way to know which of the two applies.
test('no release instruction still says to choose or infer the number', () => {
  const forbidden = [
    /\*\*Choose the version\*\*/i,
    /## Choosing the version/i,
    /you choose the next SemVer/i,
    /the next SemVer after/i,
    /Decide major\/minor\/patch/i,
  ]
  const offenders = []
  for (const file of FILES) {
    const body = read(file)
    for (const pattern of forbidden) if (pattern.test(body)) offenders.push(`${file}: ${pattern}`)
  }
  assert.deepStrictEqual(offenders, [], `old instruction left behind: ${offenders}`)
})

// Staging carries the suffix, the final release does not. They are two different phases with two different
// grammars, and swapping them means publishing a beta as final or a final on a staging channel.
test('staging asks for the number with the counter, the final release also asks for the code point', () => {
  const staging = read('skills/tickets-release-staging/SKILL.md') + read('skills/tickets-release-staging/references/release.md')
  assert.match(staging, /vX\.Y\.Z-beta\.N/, 'staging must say that the received number already carries the counter')

  const production = read('skills/tickets-release-production/SKILL.md') + read('skills/tickets-release-production/references/release.md')
  assert.match(production, /sealed commit/i, 'the final release must keep demanding the code point')
  assert.doesNotMatch(production, /-beta\.N/, 'the final release cuts no prerelease: asking for one would be a wrong order')
})
