import { generateKeyPairSync, sign } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import { openReceipt, receiptMessage, type Receipt } from '../shared/receipt'
import type { Credential } from '../shared/work'

const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const spki = publicKey
  .export({ format: 'der', type: 'spki' })
  .toString('base64')
const keys = { sample: spki }
const first: Credential = { name: '  Gia Bình  ', role: 'write', version: 1 }
const second: Credential = { ...first, role: 'test', version: 2 }
const rows = [first, second, first]
const format = 'curnul-receipt-v1'
function receipt(): Receipt {
  return {
    format,
    keyId: 'sample',
    credentials: rows,
    signature: sign(null, receiptMessage('sample', rows), privateKey).toString(
      'base64',
    ),
  }
}
async function invalid(value: unknown, map: Record<string, string> = keys) {
  await expect(openReceipt(JSON.stringify(value), map)).rejects.toThrow(
    'INVALID_RECEIPT',
  )
}
afterEach(() => vi.unstubAllGlobals())

it('signs a deterministic UTF-8 payload independently of object property order', () => {
  const reordered: Credential = { version: 1, role: 'write', name: first.name }
  const expected =
    '{"format":"curnul-receipt-v1","keyId":"sample","credentials":[{"name":"  Gia Bình  ","role":"write","version":1}]}'
  expect(
    Buffer.from(receiptMessage('sample', [reordered])).toString('utf8'),
  ).toBe(expected)
  expect(receiptMessage('sample', [first])).toEqual(
    receiptMessage('sample', [reordered]),
  )
  const decomposed = { ...first, name: first.name.normalize('NFD') }
  expect(receiptMessage('sample', [first])).not.toEqual(
    receiptMessage('sample', [decomposed]),
  )
})

it('opens a Node-signed batch in Web Crypto without network calls and preserves duplicates', async () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  const { signature } = receipt()
  const raw = JSON.stringify(
    {
      signature,
      credentials: rows.map(({ version, role, name }) => ({
        role,
        version,
        name,
      })),
      keyId: 'sample',
      format,
    },
    null,
    2,
  )
  expect(await openReceipt(raw, keys)).toEqual({
    signed: true,
    credentials: rows,
  })
  expect(fetch).not.toHaveBeenCalled()
})

it('rejects unknown and inherited keys, wrong signatures, malformed base64 and changed claims', async () => {
  const valid = receipt()
  const other = generateKeyPairSync('ed25519')
    .publicKey.export({ type: 'spki', format: 'der' })
    .toString('base64')
  await invalid(valid, { sample: other })
  await invalid(valid, { sample: 'not base64' })
  await invalid(valid, { sample: spki + ' ' })
  await invalid(valid, Object.create(keys))
  await invalid({ ...valid, keyId: 'unknown' })
  await invalid({ ...valid, keyId: 'renamed' }, { renamed: spki })
  await invalid({ ...valid, signature: valid.signature.trimEnd() + '\n' })
  await invalid({ ...valid, signature: valid.signature.slice(0, -2) })
  await invalid({ ...valid, signature: 'AAAA' })
  await invalid({ ...valid, credentials: [second, first, first] })
  await invalid({
    ...valid,
    credentials: rows.map((r) => ({ ...r, name: r.name.trim() })),
  })
})

it('never falls back to unsigned data after a receipt error', async () => {
  const valid = receipt()
  await invalid({ ...valid, signature: undefined })
  await invalid({ ...valid, format: 'curnul-private-v1' })
  await invalid({ ...valid, format: 'unknown' })
  await invalid({ ...valid, publicKey: spki })
  await invalid({
    ...valid,
    credentials: [{ ...first, source: 'private' }, second, first],
  })
  await invalid({ ...first, keyId: 'sample' })
  await invalid({ ...first, signature: valid.signature })
  await expect(openReceipt('{', keys)).rejects.toThrow('INVALID_RECEIPT')
  for (const credentials of [
    [],
    Array(51).fill(first),
    [first, { ...second, name: 'An' }],
    [{ ...first, version: 0 }],
  ]) {
    expect(() => receiptMessage('sample', credentials)).toThrow(
      'INVALID_RECEIPT',
    )
  }
})

it('opens unsigned legacy single and batch formats with the original strict validation', async () => {
  vi.stubGlobal('crypto', undefined)
  for (const [file, credentials] of [
    [first, [first]],
    [{ format: 'curnul-private-v1', credentials: rows }, rows],
  ] as const) {
    expect(await openReceipt(JSON.stringify(file), {})).toEqual({
      signed: false,
      credentials,
    })
  }
  await invalid({ ...first, source: 'extra' })
  await invalid({ format: 'curnul-private-v1', credentials: [] })
  await expect(openReceipt(JSON.stringify(receipt()), keys)).rejects.toThrow(
    'UNSUPPORTED',
  )
})

it('reports unavailable Ed25519 support separately from invalid files', async () => {
  vi.stubGlobal('crypto', {
    subtle: {
      importKey: async () => {
        throw new DOMException('Unavailable', 'NotSupportedError')
      },
      verify: vi.fn(),
    },
  })
  await expect(openReceipt(JSON.stringify(receipt()), keys)).rejects.toThrow(
    'UNSUPPORTED',
  )
})
