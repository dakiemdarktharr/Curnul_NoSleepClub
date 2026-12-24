import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cases } from '../server/cases'
import { analyzeVnptCase, analyzeVnptSample } from '../server/vnpt'

// Fictional contract and injected transport. Never read deployment settings.
const env = {
  VNPT_ENABLED: 'true',
  VNPT_EVALUATION_ENABLED: 'true',
  VNPT_ACCESS_TOKEN: 'synthetic-only',
  VNPT_SMARTBOT_CONTRACT: JSON.stringify({
    url: 'https://api.idg.vnpt.vn/mock-only/deadline',
    headers: { Authorization: 'Bearer {{ACCESS_TOKEN}}' },
    body: { question: '{{PROMPT}}' },
    path: ['answer'],
  }),
}
const unavailable = { ok: false, error: 'unavailable' }
const invalid = { ok: false, error: 'invalid_response' }
const headers = { 'Content-Type': 'application/json' }
const never = () => new Promise<void>(() => {})
const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms))

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal(
    'fetch',
    vi.fn(() => {
      throw Error('Unexpected network request')
    }),
  )
})
afterEach(() => {
  const outbound = vi.mocked(fetch).mock.calls.length
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  expect(outbound).toBe(0)
})

for (const mode of ['sample', 'case'] as const)
  describe(mode + ' adapter deadline', () => {
    const answer =
      mode === 'sample'
        ? { amount: 50_000_000, v1: true, v2: false, clause: 4 }
        : { decision: 'changed', clause: 2 }
    const success =
      mode === 'sample'
        ? { ok: true, text: '§4 · 50.000.000 VND · v1 ✓ → v2 ✗' }
        : { ok: true, label: answer }
    const payload = new TextEncoder().encode(
      JSON.stringify({ answer, debug: 'synthetic-private' }),
    )

    // Observe settlement without awaiting an uncooperative mock forever.
    function start(transport: () => Promise<Response>) {
      const send = vi.fn<typeof fetch>(transport)
      const results: unknown[] = []
      const job =
        mode === 'sample'
          ? analyzeVnptSample(env, send)
          : analyzeVnptCase(cases[0].id, env, send)
      void job.then(
        (value) => results.push(value),
        () => results.push('unexpected rejection'),
      )
      return { send, results }
    }

    async function deadline({ send, results }: ReturnType<typeof start>) {
      await vi.advanceTimersByTimeAsync(7999)
      expect(results).toEqual([])
      expect(send).toHaveBeenCalledTimes(1)
      const signal = send.mock.calls[0][1]?.signal
      expect(signal?.aborted).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      expect(results).toEqual([unavailable])
      expect(signal?.aborted).toBe(true)
      expect(send).toHaveBeenCalledTimes(1)
      expect(vi.getTimerCount()).toBe(0)
    }

    it('stops waiting even when fetch ignores abort and discards its late body', async () => {
      let finish!: (value: Response) => void
      const run = start(
        () =>
          new Promise<Response>((resolve) => {
            finish = resolve
          }),
      )
      await deadline(run)
      const cancel = vi.fn(async () => {
        throw Error('synthetic-private')
      })
      finish(
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(payload)
            },
            cancel,
          }),
          { headers },
        ),
      )
      await vi.advanceTimersByTimeAsync(1)
      expect(cancel).toHaveBeenCalledTimes(1)
      expect(run.results).toEqual([unavailable])
      expect(run.send).toHaveBeenCalledTimes(1)
      expect(vi.getTimerCount()).toBe(0)
    })

    it('uses only the remaining budget for a stalled read and does not wait for abort cleanup', async () => {
      const cancel = vi.fn(never)
      const response = new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(payload)
          },
          cancel,
        }),
        { headers },
      )
      const run = start(async () => {
        await wait(7000)
        return response
      })
      await deadline(run)
      expect(cancel).toHaveBeenCalledTimes(1)
      expect(response.body?.locked).toBe(false)
    })

    it.each(['HTTP error', 'oversized', 'wrong media type'])(
      'bounds a stuck cancellation for %s',
      async (reason) => {
        const cancel = vi.fn(never)
        const stream = new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array(65537))
          },
          cancel,
        })
        const response = new Response(stream, {
          status: reason === 'HTTP error' ? 503 : 200,
          headers:
            reason === 'wrong media type'
              ? { 'Content-Type': 'text/plain' }
              : headers,
        })
        const run = start(async () => {
          await wait(6000)
          return response
        })
        await deadline(run)
        expect(cancel).toHaveBeenCalledTimes(1)
      },
    )

    it('accepts a complete response at 7999 ms and releases the timer and reader', async () => {
      const run = start(async () => {
        await wait(7000)
        return new Response(
          new ReadableStream({
            async start(controller) {
              controller.enqueue(payload)
              await wait(999)
              controller.close()
            },
          }),
          { headers },
        )
      })
      await vi.advanceTimersByTimeAsync(7999)
      expect(run.results).toEqual([success])
      expect(run.send).toHaveBeenCalledTimes(1)
      expect(vi.getTimerCount()).toBe(0)
      expect((await run.send.mock.results[0].value).body.locked).toBe(false)
    })

    it('rejects late completion even before a delayed timer callback is dispatched', async () => {
      const clock = vi.spyOn(performance, 'now').mockReturnValue(0)
      const run = start(async () => {
        clock.mockReturnValue(8001)
        return new Response(payload, { headers })
      })
      await vi.advanceTimersByTimeAsync(0)
      expect(run.results).toEqual([unavailable])
      expect(run.send).toHaveBeenCalledTimes(1)
      expect(vi.getTimerCount()).toBe(0)
    })

    it('keeps invalid JSON distinct from HTTP errors without leaking details or leaving timers', async () => {
      for (const [response, expected] of [
        [new Response('synthetic-private', { headers }), invalid],
        [new Response('synthetic-private', { status: 429 }), unavailable],
        [new Response(new Uint8Array(65537), { headers }), invalid],
      ] as const) {
        const run = start(async () => response)
        await vi.advanceTimersByTimeAsync(0)
        expect(run.results).toEqual([expected])
        expect(run.send).toHaveBeenCalledTimes(1)
        expect(vi.getTimerCount()).toBe(0)
      }
    })
  })
