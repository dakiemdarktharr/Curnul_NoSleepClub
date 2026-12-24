import { setTimeout as pause } from 'node:timers/promises'
import { createHash } from 'node:crypto'
import { parseSample, type Sample } from '../shared/import.js'

// Only these public synthetic files may enter the demo. Publishing a release
// requires reviewing and pinning its exact bytes, independently of GitHub HEAD.
const root =
  'https://raw.githubusercontent.com/dakiemdarktharr/Curnul_NoSleepClub/103facfd9d15bd5fe41933e16f166a7f8274790a/samples/feeds'
const pagesRoot =
  'https://raw.githubusercontent.com/dakiemdarktharr/Curnul_NoSleepClub/26b0f1086378f1c178368a7a20a77842ae2e2ed3/samples/feeds/v4'
const pages = {
  ticket: [
    {
      bytes: 1283,
      hash: '99c961b5b8c5678b4c7b547473f1cb3887e153b8dc76dd424e15bc9b033ade04',
    },
    {
      bytes: 1351,
      hash: '86b55a2db764635382ac52e6c72c47dab418d070318ae213dc5ba39e15ae80ac',
    },
  ],
  sop: [
    {
      bytes: 1292,
      hash: '921222530a2066143a015685c6b5ceb562173620396f95a3e4a1129d94ad1dd4',
    },
    {
      bytes: 1348,
      hash: '14b8ea659bbde85da9fdc65e333ae497ace1bd4738637baa59ec539baf986d93',
    },
  ],
} as const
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
  url: string,
  source: Sample['source'],
  signal: AbortSignal,
  hash: string,
  expectedBytes?: number,
) {
  const request = () =>
    fetch(url, {
      signal,
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
    })
  let response = await request()
  // Only retry an explicit temporary gateway outage on this pinned GET.
  // Never extend the batch deadline or wait for a failing body to drain.
  if (
    !response.redirected &&
    [502, 503, 504].includes(response.status) &&
    !response.headers.has('retry-after')
  ) {
    void response.body?.cancel().catch(() => {})
    await pause(150 + Math.random() * 100, undefined, { signal })
    signal.throwIfAborted()
    response = await request()
  }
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
      if (size > (expectedBytes ?? maxBytes)) throw Error('Oversize')
      if (result.value.byteLength) chunks.push(result.value)
    }
  } finally {
    reader.releaseLock()
  }
  const bytes = Buffer.concat(chunks)
  if (
    (expectedBytes !== undefined && bytes.length !== expectedBytes) ||
    createHash('sha256').update(bytes).digest('hex') !== hash
  )
    throw Error('Unexpected file')
  const sample = parseSample(JSON.parse(bytes.toString('utf8')))
  if (
    sample.source !== source ||
    (expectedBytes !== undefined && sample.rows.length !== 12)
  )
    throw Error('Unexpected page')
  signal.throwIfAborted()
  return sample
}

async function paginated(source: Sample['source'], signal: AbortSignal) {
  const samples = await Promise.all(
    pages[source].map(({ hash, bytes }, index) =>
      read(
        pagesRoot + '/' + source + '-' + (index + 1) + '.json',
        source,
        signal,
        hash,
        bytes,
      ),
    ),
  )
  const ids = new Set(samples.flatMap((page) => page.rows.map((row) => row.id)))
  if (samples.length !== 2 || ids.size !== 24) throw Error('Incomplete source')
  return samples
}

type Pair<T> = { ticket: T; sop: T }
export function fetchFeeds(release: 1 | 2 | 3): Promise<Pair<Sample>>
export function fetchFeeds(release: 4): Promise<Pair<Sample[]>>
export function fetchFeeds(
  release: 1 | 2 | 3 | 4,
): Promise<Pair<Sample> | Pair<Sample[]>>
export async function fetchFeeds(release: 1 | 2 | 3 | 4) {
  if (release !== 1 && release !== 2 && release !== 3 && release !== 4)
    throw Error('INVALID_INPUT')
  const pair = new AbortController()
  const signal = AbortSignal.any([pair.signal, AbortSignal.timeout(7000)])
  try {
    if (release === 4) {
      const [ticket, sop] = await Promise.all([
        paginated('ticket', signal),
        paginated('sop', signal),
      ])
      return { ticket, sop }
    }
    const single = (source: Sample['source']) =>
      read(
        root + '/v' + release + '/' + source + '.json',
        source,
        signal,
        manifests[release][source],
      )
    const [ticket, sop] = await Promise.all([single('ticket'), single('sop')])
    return { ticket, sop }
  } catch {
    pair.abort()
    throw Error('FEED_UNAVAILABLE')
  }
}
