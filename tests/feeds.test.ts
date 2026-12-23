import { readFileSync } from 'node:fs'
import { it, expect, vi, afterEach } from 'vitest'
import { fetchFeeds } from '../server/feeds'

const root =
  'https://raw.githubusercontent.com/dakiemdarktharr/Curnul_NoSleepClub/103facfd9d15bd5fe41933e16f166a7f8274790a/'
const fixture = (url: string) =>
  readFileSync(url.slice(root.length), 'utf8').replaceAll('\r\n', '\n')
afterEach(() => {
  vi.unstubAllGlobals()
})

it.each([1, 2, 3] as const)(
  'requests only the approved release %i with no credentials',
  async (release) => {
    const fetch = vi.fn(async (url: string, options: RequestInit) => {
      expect(options).toMatchObject({
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
      })
      expect(options.headers).toBeUndefined()
      expect(options.body).toBeUndefined()
      return new Response(fixture(url))
    })
    vi.stubGlobal('fetch', fetch)
    const pair = await fetchFeeds(release)
    expect(fetch.mock.calls.map((c) => c[0])).toEqual(
      ['ticket', 'sop'].map(
        (source) => root + 'samples/feeds/v' + release + '/' + source + '.json',
      ),
    )
    expect(pair.ticket.rows).toHaveLength(release === 1 ? 3 : 4)
    expect(pair.sop.rows).toHaveLength(release === 1 ? 3 : 4)
  },
)
it('rejects unknown release without making a request', async () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  await expect(fetchFeeds(4 as 1)).rejects.toThrow('INVALID_INPUT')
  expect(fetch).not.toHaveBeenCalled()
})
it.each([
  'outage',
  'timeout',
  'redirect',
  'tampered',
  'oversize',
  'header',
  'truncated',
])('rejects both sources and aborts remaining work on %s', async (fault) => {
  const signals: AbortSignal[] = []
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    signals.push(options.signal!)
    if (url.endsWith('/ticket.json')) return new Response(fixture(url))
    if (fault === 'outage')
      return new Response('private failure', { status: 503 })
    if (fault === 'timeout')
      throw new DOMException('private error', 'TimeoutError')
    if (fault === 'redirect') return Response.redirect('https://example.org/')
    if (fault === 'header')
      return new Response(fixture(url), {
        headers: { 'content-length': '15000' },
      })
    if (fault === 'oversize') return new Response('x'.repeat(12289))
    if (fault === 'truncated') return new Response(fixture(url).slice(0, -3))
    return new Response(fixture(url).replace('procedure', 'different'))
  })
  await expect(fetchFeeds(1)).rejects.toThrow(/^FEED_UNAVAILABLE$/)
  expect(signals).toHaveLength(2)
  expect(signals.every((s) => s.aborted)).toBe(true)
})
