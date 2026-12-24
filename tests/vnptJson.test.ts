import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cases } from '../server/cases'
import {
  analyzeVnptCase,
  analyzeVnptSample,
  vnptConfigured,
} from '../server/vnpt'

const contract = JSON.stringify({
  url: 'https://api.idg.vnpt.vn/mock-only/json',
  headers: { Authorization: 'Bearer {{ACCESS_TOKEN}}' },
  body: { messages: [{ content: '{{PROMPT}}' }] },
  path: ['results', '0', 'answer'],
})
const invalid = { ok: false, error: 'invalid_response' }
const blocked = { ok: false, error: 'not_configured' }

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn())
})
afterEach(() => {
  const outbound = vi.mocked(fetch).mock.calls.length
  vi.unstubAllGlobals()
  expect(outbound).toBe(0)
})

// Keep numbers and repeated members intact until the adapter reads the bytes.
for (const mode of ['sample', 'case'] as const)
  describe(mode + ' adapter JSON', () => {
    const sample = mode === 'sample'
    const answer = sample
      ? '{"amount":50000000,"v1":true,"v2":false,"clause":4}'
      : '{"decision":"changed","clause":3}'
    const success = sample
      ? { ok: true, text: '§4 · 50.000.000 VND · v1 ✓ → v2 ✗' }
      : { ok: true, label: { decision: 'changed', clause: 3 } }
    const wrap = (value: string) => `{"results":[{"answer":${value}}]}`

    async function run(raw: string, config = contract) {
      const env = {
        VNPT_ENABLED: 'true',
        VNPT_EVALUATION_ENABLED: 'true',
        VNPT_ACCESS_TOKEN: 'synthetic-only',
        VNPT_SMARTBOT_CONTRACT: config,
      }
      const send = vi.fn<typeof fetch>(
        async () =>
          new Response(raw, {
            headers: { 'Content-Type': 'application/json' },
          }),
      )
      const result = sample
        ? await analyzeVnptSample(env, send)
        : await analyzeVnptCase(cases[0].id, env, send)
      expect(send).toHaveBeenCalledTimes(config === contract ? 1 : 0)
      expect(vnptConfigured(env)).toBe(config === contract)
      return result
    }

    it.each([
      ['path', contract.replace('{', '{"path":["other"],')],
      [
        'nested template',
        contract.replace('"content"', '"con\\u0074ent":"private","content"'),
      ],
    ])('blocks duplicate %s before dispatch', async (_, config) => {
      expect(await run(wrap(answer), config)).toStrictEqual(blocked)
    })

    it.each([
      ['root', wrap(answer).replace('{', '{"results":[],')],
      [
        'answer path',
        wrap(answer).replace('"answer"', '"ans\\u0077er":null,"answer"'),
      ],
      [
        'unused nested metadata',
        wrap(answer).replace('{', '{"debug":[[{"x":1,"x":1}]],'),
      ],
      [
        'deep metadata',
        `{"debug":${'['.repeat(8000)}{"x":0,"x":1}${']'.repeat(8000)},"results":[{"answer":${answer}}]}`,
      ],
    ])('rejects duplicate members in %s', async (_, raw) => {
      expect(await run(raw)).toStrictEqual(invalid)
    })

    for (const format of ['object', 'string']) {
      const encode = (text: string) =>
        wrap(format === 'string' ? JSON.stringify(text) : text)
      it.each([
        [
          'contradiction',
          answer.replace('{', sample ? '{"v1":false,' : '{"decision":"same",'),
        ],
        [
          'rounded clause with exponent',
          answer.replace(
            /\d}$/,
            sample ? '40000000000000001e-16}' : '30000000000000001e-16}',
          ),
        ],
        ['escaped alias', answer.replace('{', '{"clau\\u0073e":1,')],
        [
          'rounded number',
          sample
            ? answer.replace('50000000', '50000000.000000001')
            : answer.replace(':3', ':2.99999999999999999'),
        ],
      ])(`rejects %s in a JSON ${format} answer`, async (_, value) => {
        expect(await run(encode(value))).toStrictEqual(invalid)
      })

      it.each(['.0', 'e0'])(
        `accepts exact integers with %s in a JSON ${format} and independent metadata`,
        async (suffix) => {
          const value = answer.replace(/(\d)\}$/, `$1${suffix}}`)
          const metadata = JSON.stringify([
            [{ clause: 0.25, note: '}"answer": [\\' }, { clause: 0.5 }],
          ])
          expect(
            await run(encode(value).replace('{', `{"debug":${metadata},`)),
          ).toStrictEqual(success)
        },
      )
    }
  })
