import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { scorePrivacy } from '../bench/privacyScore.ts'
import { privacyFindings } from '../shared/privacy.ts'

// Only the three public, synthetic fixtures are accepted. No row text in output.
try {
  const datasets = ['cases', 'challenge', 'validation']
  const requested = process.argv.slice(2)
  if (
    requested.length > 1 ||
    (requested.length && !datasets.includes(requested[0]))
  )
    throw Error()
  const fingerprints = {
    cases: '590bb203ecced044e669fbdccd40b10d0a889b179942502a889342200aeebe9c',
    validation:
      '0ccad281df6d82a2c8717e08fcf8329c4ae08d174002fabb4cfde5035f8d8e93',
    challenge:
      '62ed14a08f7328923af47dd3d2caa82e1554fc9fc1b4a5494e1e929b017e628f',
  }
  const seen = new Set()
  const results = {}
  for (const name of datasets) {
    const raw = readFileSync(
      new URL('../bench/privacy-' + name + '.json', import.meta.url),
      'utf8',
    ).replaceAll('\r\n', '\n')
    const sha256 = createHash('sha256').update(raw).digest('hex')
    if (sha256 !== fingerprints[name]) throw Error()
    const rows = JSON.parse(raw)
    const stats = scorePrivacy(rows, privacyFindings)
    for (const row of rows) {
      const key = row.text.trim().normalize('NFC')
      if (seen.has(key)) throw Error()
      seen.add(key)
    }
    if (requested.length && requested[0] !== name) continue
    results[name] = {
      sha256,
      ...stats,
    }
  }
  console.log(JSON.stringify(results, null, 2))
} catch {
  console.error('INVALID_PRIVACY_EVALUATION')
  process.exitCode = 1
}
