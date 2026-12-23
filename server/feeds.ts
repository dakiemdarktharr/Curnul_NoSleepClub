import { createHash } from 'node:crypto'
import { parseSample, type Sample } from '../shared/import.js'

// Only these public synthetic files may enter the demo. Publishing a release
// requires reviewing and pinning its exact bytes, independently of GitHub HEAD.
const root =
  'https://raw.githubusercontent.com/dakiemdarktharr/Curnul_NoSleepClub/103facfd9d15bd5fe41933e16f166a7f8274790a/samples/feeds'
const manifests = {
  3: {
    ticket: 'f6fd6146da60f1b61b5d4072ff26eb06c6b789aef9ff4b9af4dcefcacec3bc9e',
    sop: 'a22ffe7a74d85a5cbcea4fad4322812c2f20df473cdc4f493116d6310a52b475',
  },
  1: {
    ticket: '2687fd8c8e359863253ad7256f764f917612ec1e397ab9d4a34eb01e201e0c45',
    sop: '6025b26737f7597a4582df6ed4a4aca940e1ee87640cde76ffff3061a57cefe1',
  },
  2: {
    ticket: '761f363709b25131964b1fe16a855d166806214894724385d09396467253beb7',
    sop: 'beb256268f90c841b61a223b8908df7b8b02e63ac70f9f98fe357aec7e897de1',
  },
}
const maxBytes = 12288
async function read(
  release: 1 | 2 | 3,
  source: Sample['source'],
  signal: AbortSignal,
) {
  const response = await fetch(root + '/v' + release + '/' + source + '.json', {
    signal,
    redirect: 'error',
    credentials: 'omit',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
  })
  if (
    response.status !== 200 ||
    response.redirected ||
    !response.body ||
    Number(response.headers.get('content-length')) > maxBytes
  )
    throw Error('Bad response')
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const result = await reader.read()
      if (result.done) break
      size += result.value.byteLength
      if (size > maxBytes) throw Error('Oversize')
      if (result.value.byteLength) chunks.push(result.value)
    }
  } finally {
    reader.releaseLock()
  }
  const bytes = Buffer.concat(chunks)
  if (
    createHash('sha256').update(bytes).digest('hex') !==
    manifests[release][source]
  )
    throw Error('Unexpected file')
  const sample = parseSample(JSON.parse(bytes.toString('utf8')))
  if (sample.source !== source) throw Error('Unexpected source')
  return sample
}
export async function fetchFeeds(release: 1 | 2 | 3) {
  if (release !== 1 && release !== 2 && release !== 3) throw Error('INVALID_INPUT')
  const pair = new AbortController()
  const signal = AbortSignal.any([pair.signal, AbortSignal.timeout(7000)])
  try {
    const [ticket, sop] = await Promise.all([
      read(release, 'ticket', signal),
      read(release, 'sop', signal),
    ])
    return { ticket, sop }
  } catch {
    pair.abort()
    throw Error('FEED_UNAVAILABLE')
  }
}
