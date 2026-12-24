import { readFileSync } from 'node:fs'
import { it, expect, vi, afterEach } from 'vitest'
import { fetchFeeds } from '../server/feeds'

const root =
  'https://raw.githubusercontent.com/dakiemdarktharr/Curnul_NoSleepClub/103facfd9d15bd5fe41933e16f166a7f8274790a/'
const fixture = (url: string) =>
  readFileSync(url.slice(root.length), 'utf8').replaceAll('\r\n', '\n')
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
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
  await expect(fetchFeeds(5 as 1)).rejects.toThrow('INVALID_INPUT')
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
  expect(signals).toHaveLength(fault === 'outage' ? 3 : 2)
  expect(signals.every((s) => s.aborted)).toBe(true)
})
const v4root =
  'https://raw.githubusercontent.com/dakiemdarktharr/Curnul_NoSleepClub/26b0f1086378f1c178368a7a20a77842ae2e2ed3/samples/feeds/v4/'
const urls = ['ticket-1.json', 'ticket-2.json', 'sop-1.json', 'sop-2.json'].map(
  (file) => v4root + file,
)
it('starts all pinned pages together and returns them in order even when completed backwards', async () => {
  const requests = new Map<string, (response: Response) => void>()
  const signals = new Set<AbortSignal>()
  const timeout = vi.spyOn(AbortSignal, 'timeout')
  vi.stubGlobal('fetch', (url: string, options: RequestInit) => {
    expect(options).toEqual({
      signal: expect.any(AbortSignal),
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
    })
    signals.add(options.signal!)
    return new Promise<Response>((resolve) => requests.set(url, resolve))
  })
  const result = fetchFeeds(4)
  expect([...requests.keys()]).toEqual(urls)
  expect(signals.size).toBe(1)
  expect(timeout).toHaveBeenCalledExactlyOnceWith(7000)
  for (const url of [...urls].reverse())
    requests.get(url)!(new Response(fixture(url)))
  const feeds = await result
  for (const source of ['ticket', 'sop'] as const) {
    const pages = feeds[source]
    expect(pages).toHaveLength(2)
    expect(pages.map((p) => p.source)).toEqual([source, source])
    expect(pages.map((p) => p.rows.length)).toEqual([12, 12])
    expect(pages.flatMap((p) => p.rows.map((row) => row.id))).toEqual(
      Array.from(
        { length: 24 },
        (_, i) => 'DEMO-' + (source === 'ticket' ? 'T' : 'S') + '-' + (801 + i),
      ),
    )
  }
})

it.each([
  'missing',
  'swapped',
  'wrong source',
  'tampered',
  'oversize',
  'truncated',
  'redirect',
  'timeout',
])('rejects the complete paginated batch for a %s response', async (fault) => {
  const signals: AbortSignal[] = []
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    signals.push(options.signal!)
    if (url === urls[0])
      return new Promise<Response>((_, reject) =>
        options.signal!.addEventListener(
          'abort',
          () => reject(Error('cancelled')),
          { once: true },
        ),
      )
    if (url !== urls[3]) return new Response(fixture(url))
    if (fault === 'missing') return new Response(null, { status: 404 })
    if (fault === 'swapped') return new Response(fixture(urls[2]))
    if (fault === 'wrong source') return new Response(fixture(urls[1]))
    if (fault === 'oversize') return new Response(fixture(url) + ' ')
    if (fault === 'truncated') return new Response(fixture(url).slice(0, -1))
    if (fault === 'redirect')
      return Response.redirect('https://example.invalid/')
    if (fault === 'timeout') throw new DOMException('test', 'TimeoutError')
    return new Response(fixture(url).replace('DEMO-S-813', 'DEMO-S-999'))
  })
  await expect(fetchFeeds(4)).rejects.toThrow(/^FEED_UNAVAILABLE$/)
  expect(signals).toHaveLength(4)
  expect(signals.every((s) => s.aborted)).toBe(true)
})

it('propagates one deadline to all outstanding pages', async () => {
  const clock = new AbortController()
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(clock.signal)
  const cancelled: string[] = []
  vi.stubGlobal(
    'fetch',
    (url: string, options: RequestInit) =>
      new Promise<Response>((_, reject) => {
        options.signal!.addEventListener(
          'abort',
          () => {
            cancelled.push(url)
            reject(options.signal!.reason)
          },
          { once: true },
        )
      }),
  )
  const result = fetchFeeds(4)
  clock.abort()
  await expect(result).rejects.toThrow('FEED_UNAVAILABLE')
  expect(timeout).toHaveBeenCalledExactlyOnceWith(7000)
  expect(cancelled).toEqual(urls)
})

it.each([502, 503, 504])(
  'retries only the failed page after %i, with the original deadline',
  async (status) => {
    const clock = vi.spyOn(AbortSignal, 'timeout')
    const cancel = vi.fn()
    let first = true
    const fetch = vi.fn(async (url: string, options: RequestInit) => {
      if (url === urls[3] && first) {
        first = false
        return new Response(new ReadableStream({ cancel }), { status })
      }
      return new Response(fixture(url))
    })
    vi.stubGlobal('fetch', fetch)
    const pair = await fetchFeeds(4)
    expect(pair.sop.flatMap((p) => p.rows)).toHaveLength(24)
    expect(cancel).toHaveBeenCalledTimes(1)
    expect(clock).toHaveBeenCalledTimes(1)
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([...urls, urls[3]])
    expect(fetch.mock.calls[4][1]).toEqual(fetch.mock.calls[3][1])
  },
)
it.each([429, 503, 504])(
  'does not override Retry-After or retry rate limits (%i)',
  async (status) => {
    const fetch = vi.fn(async (url: string) =>
      url === urls[3]
        ? new Response(null, {
            status,
            headers:
              status === 429
                ? {}
                : { 'Retry-After': status === 503 ? '120' : '' },
          })
        : new Response(fixture(url)),
    )
    vi.stubGlobal('fetch', fetch)
    await expect(fetchFeeds(4)).rejects.toThrow('FEED_UNAVAILABLE')
    expect(fetch).toHaveBeenCalledTimes(4)
  },
)
it('cancels a pending retry when the shared deadline expires', async () => {
  const clock = new AbortController()
  vi.spyOn(AbortSignal, 'timeout').mockReturnValue(clock.signal)
  const fetch = vi.fn(async (url: string) =>
    url === urls[3]
      ? new Response(
          new ReadableStream({
            cancel() {
              queueMicrotask(() => clock.abort())
            },
          }),
          { status: 502 },
        )
      : new Response(fixture(url)),
  )
  vi.stubGlobal('fetch', fetch)
  await expect(fetchFeeds(4)).rejects.toThrow('FEED_UNAVAILABLE')
  expect(fetch).toHaveBeenCalledTimes(4)
})
it('checks the pinned bytes again on the last attempt', async () => {
  let calls = 0
  vi.stubGlobal('fetch', async (url: string) =>
    url !== urls[3]
      ? new Response(fixture(url))
      : ++calls === 1
        ? new Response(null, { status: 503 })
        : new Response(fixture(url).replace('DEMO-S-813', 'DEMO-S-999')),
  )
  await expect(fetchFeeds(4)).rejects.toThrow('FEED_UNAVAILABLE')
  expect(calls).toBe(2)
})
