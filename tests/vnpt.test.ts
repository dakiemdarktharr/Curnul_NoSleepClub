import { describe, expect, it, vi } from 'vitest'
import { analyzeVnptSample, vnptConfigured } from '../server/vnpt'

// Fictional wire contract. Never call the network, even if the host has live secrets.
const contract = {
  url: 'https://api.idg.vnpt.vn/smartbot/mock-only',
  headers: { Authorization: 'Bearer {{ACCESS_TOKEN}}', 'Token-id': '{{TOKEN_ID}}', 'Token-key': '{{TOKEN_KEY}}' },
  body: { bot: '{{BOT_ID}}', messages: [{ content: '{{PROMPT}}' }] },
  path: ['result', '0', 'answer'],
}
const env = {
  VNPT_ENABLED: 'true', VNPT_ACCESS_TOKEN: 'mock-secret', VNPT_TOKEN_ID: 'mock-id',
  VNPT_TOKEN_KEY: 'mock-key', VNPT_BOT_ID: 'sample-bot',
  VNPT_SMARTBOT_CONTRACT: JSON.stringify(contract),
}
const answer = { amount: 50_000_000, v1: true, v2: false, clause: 4 }
const payload = (value: unknown) => Response.json({ result: [{ answer: value }] })

describe('VNPT synthetic sample', () => {
  it('requires explicit enablement and a complete operator contract', async () => {
    const send = vi.fn<typeof fetch>()
    for (const name of Object.keys(env)) {
      const incomplete = { ...env, [name]: '' }
      expect(vnptConfigured(incomplete)).toBe(false)
      expect(await analyzeVnptSample(incomplete, send)).toEqual({ ok: false, error: 'not_configured' })
    }
    expect(send).not.toHaveBeenCalled()
  })

  it('rejects unsafe destinations, misplaced secrets and missing placeholders before sending', async () => {
    const send = vi.fn<typeof fetch>()
    for (const patch of [
      { url: 'https://api.idg.vnpt.vn.example/test' }, { url: 'http://api.idg.vnpt.vn/test' },
      { url: contract.url + '?token={{ACCESS_TOKEN}}' }, { url: 'https://api.idg.vnpt.vn@invalid.test/x' },
      { body: { text: '{{ACCESS_TOKEN}}', ask: '{{PROMPT}}' } }, { body: {} },
      { headers: { Cookie: '{{ACCESS_TOKEN}}' } }, { path: [] },
    ]) {
      const cfg = { ...env, VNPT_SMARTBOT_CONTRACT: JSON.stringify({ ...contract, ...patch }) }
      expect((await analyzeVnptSample(cfg, send)).ok).toBe(false)
    }
    expect(send).not.toHaveBeenCalled()
  })

  it('sends only the fixed sample and releases a normalized result', async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValue(payload(JSON.stringify(answer)))
    expect(vnptConfigured(env)).toBe(true)
    const result = await analyzeVnptSample({ ...env, USER_TEXT: 'private-note' }, send)
    expect(result).toEqual({ ok: true, text: expect.stringContaining('50.000.000') })
    expect(send).toHaveBeenCalledTimes(1)
    const [url, options] = send.mock.calls[0]
    expect(url).toBe(contract.url)
    expect(options).toMatchObject({ method: 'POST', redirect: 'error', credentials: 'omit', cache: 'no-store' })
    expect(options?.signal).toBeInstanceOf(AbortSignal)
    expect(new Headers(options?.headers).get('Authorization')).toBe('Bearer mock-secret')
    expect(options?.body).toContain('SOP v1 §4')
    expect(options?.body).toContain('sample-bot')
    expect(options?.body).not.toMatch(/mock-secret|mock-key|private-note/)
  })

  it('rejects malformed, oversized, contradictory or ungrounded answers', async () => {
    for (const res of [
      payload({ ...answer, amount: 1 }), payload({ ...answer, v1: false }), payload({ ...answer, clause: 5 }),
      payload({ ...answer, extra: 'private-note' }), payload('invalid'), Response.json({}),
      new Response('html'), payload('x'.repeat(65536)),
    ]) {
      expect(await analyzeVnptSample(env, vi.fn<typeof fetch>().mockResolvedValue(res)))
        .toEqual({ ok: false, error: 'invalid_response' })
    }
  })

  it('does not retry or leak provider errors', async () => {
    for (const send of [
      vi.fn<typeof fetch>().mockResolvedValue(new Response('mock-secret', { status: 429 })),
      vi.fn<typeof fetch>().mockRejectedValue(new Error('mock-secret')),
    ]) {
      expect(await analyzeVnptSample(env, send)).toEqual({ ok: false, error: 'unavailable' })
      expect(send).toHaveBeenCalledTimes(1)
    }
  })
})
