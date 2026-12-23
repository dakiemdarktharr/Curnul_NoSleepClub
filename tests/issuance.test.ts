import { generateKeyPairSync } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import { issueReceipt } from '../server/receipt'
import { openReceipt } from '../shared/receipt'
import { receiptKeys } from '../shared/receiptKeys'
import type { Wallet } from '../shared/wallet'

vi.mock('../shared/receiptKeys.js', () => ({
  currentReceiptKey: 'test-only',
  receiptKeys: {} as Record<string, string>,
}))
const batch: Wallet = {
  format: 'curnul-private-v1',
  credentials: [{ name: 'Tâm', role: 'approve', version: 3 }],
}
afterEach(() => {
  vi.unstubAllEnvs()
  delete (receiptKeys as Record<string, string>)['test-only']
})

it('production rejects missing, malformed or unpinned signing keys and preview never signs', () => {
  vi.stubEnv('VERCEL_ENV', 'production')
  vi.stubEnv('CURNUL_RECEIPT_V1_PKCS8', '')
  expect(() => issueReceipt(batch)).toThrow('UNAVAILABLE')
  vi.stubEnv('CURNUL_RECEIPT_V1_PKCS8', 'not-a-key')
  expect(() => issueReceipt(batch)).toThrow('UNAVAILABLE')
  const { privateKey } = generateKeyPairSync('ed25519')
  vi.stubEnv(
    'CURNUL_RECEIPT_V1_PKCS8',
    privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'),
  )
  expect(() => issueReceipt(batch)).toThrow('UNAVAILABLE')
  vi.stubEnv('VERCEL_ENV', 'preview')
  expect(issueReceipt(batch)).toEqual(batch)
})
it('signs only the allowed synthetic credential fields and verifies locally', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  Object.assign(receiptKeys, {
    'test-only': publicKey
      .export({ format: 'der', type: 'spki' })
      .toString('base64'),
  })
  vi.stubEnv('VERCEL_ENV', 'production')
  vi.stubEnv(
    'CURNUL_RECEIPT_V1_PKCS8',
    privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'),
  )
  const signed = issueReceipt(batch)
  expect(Object.keys(signed).sort()).toEqual([
    'credentials',
    'format',
    'keyId',
    'signature',
  ])
  expect(await openReceipt(JSON.stringify(signed), receiptKeys)).toEqual({
    credentials: batch.credentials,
    signed: true,
  })
  expect(() =>
    issueReceipt({
      ...batch,
      credentials: [
        { ...batch.credentials[0], title: 'Private' },
      ] as unknown as Wallet['credentials'],
    }),
  ).toThrow('UNAVAILABLE')
})
