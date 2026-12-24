import { expect, it, vi } from 'vitest'
import { cases } from '../server/cases'
import { analyzeVnptCase } from '../server/vnpt'

// All calls use synthetic configuration and injected fetch mocks.
const contract = {
  url: 'https://api.idg.vnpt.vn/mock-only/cases',
  headers: { Authorization: 'Bearer {{ACCESS_TOKEN}}' },
  body: { bot: '{{BOT_ID}}', messages: [{ content: '{{PROMPT}}' }] },
  path: ['results', '0', 'answer'],
}
const env = {
  VNPT_ENABLED: 'true',
  VNPT_EVALUATION_ENABLED: 'true',
  VNPT_ACCESS_TOKEN: 'synthetic-token',
  VNPT_BOT_ID: 'synthetic-bot',
  VNPT_SMARTBOT_CONTRACT: JSON.stringify(contract),
  USER_TEXT: 'private-note',
  VNPT_WORKSPACE_CODE: 'private-workspace',
}
const id = cases[0].id
const answer = { decision: 'changed', clause: 2 }
const payload = (value: unknown) =>
  Response.json({
    results: [{ answer: value }],
    debug: 'private-provider-details',
  })

it('requires the evaluation opt-in independently of the sample transport contract', async () => {
  const send = vi.fn<typeof fetch>()
  for (const patch of [
    ...[undefined, '', 'false', 'TRUE', '1', 'true '].map(
      (VNPT_EVALUATION_ENABLED) => ({ VNPT_EVALUATION_ENABLED }),
    ),
    { VNPT_ENABLED: 'false' },
    { VNPT_ACCESS_TOKEN: '' },
    { VNPT_BOT_ID: '' },
    { VNPT_SMARTBOT_CONTRACT: '{' },
    ...[
      { url: 'https://api.idg.vnpt.vn.invalid/mock' },
      { url: 'http://api.idg.vnpt.vn/mock' },
      { headers: { Cookie: '{{ACCESS_TOKEN}}' } },
      { body: { key: '{{ACCESS_TOKEN}}', question: '{{PROMPT}}' } },
      { body: { question: '{{PROMPT}}', second: '{{PROMPT}}' } },
      { body: {} },
      { path: [] },
    ].map((change) => ({
      VNPT_SMARTBOT_CONTRACT: JSON.stringify({ ...contract, ...change }),
    })),
  ]) {
    expect(await analyzeVnptCase(id, { ...env, ...patch }, send)).toEqual({
      ok: false,
      error: 'not_configured',
    })
  }
  expect(send).not.toHaveBeenCalled()
})

it('rejects unknown or modified identifiers before dispatch', async () => {
  const send = vi.fn<typeof fetch>()
  for (const unknown of [
    '',
    'C00',
    'C31',
    id.toLowerCase(),
    id + ' ',
    id + '\nprivate-note',
    'constructor',
  ]) {
    expect(await analyzeVnptCase(unknown, env, send)).toEqual({
      ok: false,
      error: 'not_configured',
    })
  }
  expect(send).not.toHaveBeenCalled()
})

it('sends each canonical before/after pair and amount without case metadata or private inputs', async () => {
  const send = vi
    .fn<typeof fetch>()
    .mockImplementation(async () => payload(JSON.stringify(answer)))
  for (const c of cases) {
    expect(await analyzeVnptCase(c.id, env, send)).toEqual({
      ok: true,
      label: answer,
    })
    const [url, options] = send.mock.calls.at(-1)!
    expect(url).toBe(contract.url)
    expect(options).toMatchObject({
      method: 'POST',
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
    })
    expect(options?.signal).toBeInstanceOf(AbortSignal)
    expect(new Headers(options?.headers).get('Authorization')).toBe(
      'Bearer synthetic-token',
    )
    const body = JSON.parse(String(options?.body))
    expect(body).toEqual({
      bot: env.VNPT_BOT_ID,
      messages: [{ content: expect.any(String) }],
    })
    const prompt = body.messages[0].content.replaceAll('\\n', '\n')
    expect(prompt).toContain(c.before)
    expect(prompt).toContain(c.after)
    expect(prompt).toContain(String(c.amount))
    expect(prompt).not.toMatch(
      /\b(C\d{2}|dev|evaluation|split|gold|labels?)\b|private-note|private-workspace|synthetic-token/i,
    )
  }
  expect(send).toHaveBeenCalledTimes(cases.length)
})

it('returns only normalized decision and clause for every supported combination', async () => {
  for (const decision of ['changed', 'same', 'uncertain']) {
    for (const clause of [1, 2, 3]) {
      const label = { decision, clause }
      const send = vi.fn<typeof fetch>().mockResolvedValue(payload(label))
      expect(await analyzeVnptCase(id, env, send)).toEqual({ ok: true, label })
    }
  }
})

it('rejects invalid labels, extra fields, wrong envelopes and oversized responses', async () => {
  for (const response of [
    ...[
      null,
      [answer],
      {},
      { decision: 'same' },
      { clause: 2 },
      { ...answer, decision: 'Changed' },
      { ...answer, decision: 'unknown' },
      ...[0, 4, 1.5, '2', true, null].map((clause) => ({ ...answer, clause })),
      { ...answer, reason: 'private-note' },
      JSON.stringify({ ...answer, id }),
      'private-note',
      'Answer ' + JSON.stringify(answer),
      { amount: 50000000, v1: true, v2: false, clause: 4 },
    ].map(payload),
    Response.json({ answer }),
    Response.json({ results: [{ answer }], padding: 'x'.repeat(65536) }),
    new Response(JSON.stringify({ results: [{ answer }] }), {
      headers: { 'Content-Type': 'text/plain' },
    }),
    new Response('{', { headers: { 'Content-Type': 'application/json' } }),
  ]) {
    const send = vi.fn<typeof fetch>().mockResolvedValue(response)
    expect(await analyzeVnptCase(id, env, send)).toEqual({
      ok: false,
      error: 'invalid_response',
    })
    expect(send).toHaveBeenCalledTimes(1)
  }
})

it('never retries or exposes provider details on redirects, HTTP or transport failures', async () => {
  const redirected = Object.defineProperty(payload(answer), 'redirected', {
    value: true,
  })
  for (const send of [
    vi.fn<typeof fetch>().mockResolvedValue(redirected),
    vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('private-note', { status: 429 })),
    vi.fn<typeof fetch>().mockRejectedValue(new Error('private-note')),
  ]) {
    expect(await analyzeVnptCase(id, env, send)).toEqual({
      ok: false,
      error: 'unavailable',
    })
    expect(send).toHaveBeenCalledTimes(1)
  }
})
