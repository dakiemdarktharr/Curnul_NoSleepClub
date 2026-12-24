import { afterEach, expect, it, vi } from 'vitest'
import { sendWorkspace } from '../src/sendWorkspace'
import { RejectedWrite } from '../server/storage'
import handler from '../api/workspace'
import { execute } from '../server/service'
vi.mock('../server/service.js', () => ({ execute: vi.fn(), lifetime: 43200 }))

const create = { action: 'create', requestId: 'same' }
const rejected = () =>
  new Response(null, { status: 409, headers: { 'X-Curnul-Write': 'rejected' } })
afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetAllMocks()
  vi.unstubAllEnvs()
})

it('marks only an explicitly rejected conditional create, never a business conflict or ambiguous error', async () => {
  vi.stubEnv('VERCEL', '1')
  for (const [input, error, marked] of [
    [create, new RejectedWrite(), true],
    [create, new Error('CONFLICT'), false],
    [create, new Error('UNAVAILABLE'), false],
    [{ action: 'create' }, new RejectedWrite(), false],
    [{ ...create, action: 'withdraw' }, new RejectedWrite(), false],
  ] as const) {
    vi.mocked(execute).mockRejectedValueOnce(error)
    const setHeader = vi.fn()
    const response = { setHeader, end: vi.fn(), statusCode: 0 }
    await handler(
      {
        method: 'POST',
        headers: {
          origin: 'https://example.invalid',
          host: 'example.invalid',
          'content-type': 'application/json',
        },
        body: input,
      } as never,
      response as never,
    )
    expect(
      setHeader.mock.calls.some(
        ([k, v]) => k === 'X-Curnul-Write' && v === 'rejected',
      ),
    ).toBe(marked)
    expect(response.statusCode).toBe(
      error.message === 'UNAVAILABLE' ? 503 : 409,
    )
  }
})
it('withholds switched data when publication outlasts the usable cookie lifetime', async () => {
  vi.stubEnv('VERCEL', '1')
  const clock = vi.spyOn(Date, 'now').mockReturnValue(100000)
  try {
    for (const remaining of [-1, 0, 999, 1000]) {
      vi.mocked(execute).mockResolvedValueOnce({
        body: {
          ok: true,
          workspace: {
            actor: { role: 'viewer' },
            organization: 'Private destination',
          } as never,
        },
        cookie: 'new-session',
        cookieExpires: Date.now() + remaining,
      })
      const response = { setHeader: vi.fn(), end: vi.fn(), statusCode: 0 }
      await handler(
        {
          method: 'POST',
          headers: {
            host: 'example.invalid',
            origin: 'https://example.invalid',
            'content-type': 'application/json',
          },
          body: { action: 'switchWorkspace' },
        } as never,
        response as never,
      )
      const allowed = remaining >= 1000
      expect(response.statusCode).toBe(allowed ? 200 : 401)
      expect(
        response.end.mock.calls[0][0].includes('Private destination'),
      ).toBe(allowed)
      const cookie = response.setHeader.mock.calls.find(
        ([k]) => k === 'Set-Cookie',
      )
      if (allowed) expect(cookie?.[1]).toContain('Max-Age=1;')
      else expect(cookie).toBeUndefined()
    }
  } finally {
    clock.mockRestore()
  }
})

it('bounds retries for contention with one deadline and one serialized request', async () => {
  const fetch = vi.fn(async (_url: string, _opts: RequestInit) => rejected())
  vi.stubGlobal('fetch', fetch)
  expect((await sendWorkspace(create, () => true)).status).toBe(409)
  expect(fetch).toHaveBeenCalledTimes(4)
  expect(new Set(fetch.mock.calls.map((c) => c[1].signal)).size).toBe(1)
  expect(new Set(fetch.mock.calls.map((c) => c[1].body))).toEqual(
    new Set([JSON.stringify(create)]),
  )
})
it('stops for a changed session, missing key, non-create action, ordinary conflict or uncertain response', async () => {
  for (const [payload, res, active] of [
    [create, rejected(), false],
    [{ action: 'create' }, rejected(), true],
    [{ ...create, action: 'verify' }, rejected(), true],
    [create, new Response(null, { status: 409 }), true],
    [
      create,
      new Response(null, {
        status: 503,
        headers: { 'X-Curnul-Write': 'rejected' },
      }),
      true,
    ],
  ] as const) {
    const fetch = vi.fn(async () => res)
    vi.stubGlobal('fetch', fetch)
    await sendWorkspace(payload, () => active)
    expect(fetch).toHaveBeenCalledTimes(1)
  }
  const failed = vi.fn(async () => {
    throw Error('lost')
  })
  vi.stubGlobal('fetch', failed)
  await expect(sendWorkspace(create, () => true)).rejects.toThrow('lost')
  expect(failed).toHaveBeenCalledTimes(1)
})
