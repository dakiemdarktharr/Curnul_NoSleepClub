import { expect, it } from 'vitest'
import { readWallet } from '../shared/wallet'
const a = { name: 'Demo Author', role: 'write', version: 1 }
const bundle = (credentials: unknown[]) => ({
  format: 'curnul-private-v1',
  credentials,
})
it('opens original and batch files, preserving identical-looking records', () => {
  expect(readWallet(JSON.stringify(a))).toEqual([a])
  expect(readWallet(JSON.stringify(bundle([a, a])))).toEqual([a, a])
})
it('rejects unknown versions, mixed owners, extra data, invalid roles and large batches', () => {
  for (const entry of [
    { ...a, version: 0 },
    { ...a, role: 'owner' },
    { ...a, source: 'SOP' },
    { ...a, version: 1.5 },
    { ...a, name: '' },
    { ...a, name: 'Demo\nName' },
    null,
    {},
  ]) {
    expect(() => readWallet(JSON.stringify(entry))).toThrow()
  }
  for (const value of [
    bundle([]),
    bundle(Array(51).fill(a)),
    bundle([a, { ...a, name: 'Another' }]),
    { ...bundle([a]), debug: true },
    { ...bundle([a]), format: 'other' },
  ])
    expect(() => readWallet(JSON.stringify(value))).toThrow()
})
