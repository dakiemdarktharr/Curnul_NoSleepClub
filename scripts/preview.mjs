import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { preview } from 'vite'

// Programmatic preview avoids the CLI's per-worktree lock. Bind only to
// loopback on the fixed ports used by the isolated Playwright suites.
const port = Number(process.argv[2])
if (![43173, 4174, 4175, 4176, 43180, 43174, 43175, 43176].includes(port))
  throw new Error('Invalid test port')
// This ephemeral key is only for synthetic MFA sessions on the isolated test server.
if (port === 4176)
  process.env.CURNUL_TOTP_V1_KEY = randomBytes(32).toString('hex')
// Only this test process simulates the public feeds. The deployed connector
// always fetches both remote sources and checks each page's pinned digest.
if (port === 4176) {
  const realFetch = globalThis.fetch
  const outages = new Map([['v1/sop.json', 2], ['v4/sop-2.json', 2], ['v2/ticket.json', 1]])
  globalThis.fetch = async (url, init) => {
    if (!String(url).startsWith('https://raw.githubusercontent.com/'))
      return realFetch(url, init)
    const match =
      /\/samples\/feeds\/((?:v[123]\/(?:ticket|sop)|v4\/(?:ticket|sop)-[12])\.json)$/.exec(
        String(url),
      )
    if (!match) throw Error('Unexpected feed path')
    const failures = outages.get(match[1])
    if (failures) {
      outages.set(match[1], failures - 1)
      return new Response(null, { status: 503 })
    }
    const text = await readFile('samples/feeds/' + match[1], 'utf8')
    return new Response(text.replaceAll('\r\n', '\n'))
  }
}
await preview({ preview: { host: '127.0.0.1', port, strictPort: true } })
