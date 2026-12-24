import { memberGuard } from './memberGuard'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { execute } from '../server/service'
import { generateKeyPairSync, sign } from 'node:crypto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  issuePortableReceipt,
  issueReceipt,
  issueStatusReceipt,
} from '../server/receipt'
import { openReceipt, type Receipt } from '../shared/receipt'
import type { Wallet } from '../shared/wallet'
import type { Credential } from '../shared/work'

vi.mock('../shared/receiptKeys.js', () => ({
  currentReceiptKey: 'fixture',
  get receiptKeys() {
    return keys
  },
}))

const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const keyId = 'fixture'
const keys = {
  fixture: publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
}
const first: Credential = { name: '  Gia Bình  ', role: 'detect', version: 1 }
const second: Credential = { name: first.name, role: 'approve', version: 27 }
const rows = [first, second, { ...first }]
const wallet = (credentials = rows): Wallet => ({
  format: 'curnul-private-v1',
  credentials,
})
const portable = 'curnul-portable-v1'
const signed = 'curnul-receipt-v1'

beforeEach(() => {
  vi.stubEnv('VERCEL_ENV', 'production')
  vi.stubEnv(
    'CURNUL_RECEIPT_V1_PKCS8',
    privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'),
  )
  vi.stubGlobal(
    'fetch',
    vi.fn().mockRejectedValue(Error('Unexpected network request')),
  )
})
afterEach(() => {
  try {
    expect(fetch).not.toHaveBeenCalled()
  } finally {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  }
})

// Independent wire fixtures let us test inner validation with a valid outer signature.
function seal<T extends object>(payload: T) {
  const signature = sign(
    null,
    Buffer.from(JSON.stringify(payload)),
    privateKey,
  ).toString('base64')
  return { ...payload, signature }
}
function single(row: Credential): Receipt {
  return seal({
    format: signed,
    keyId,
    credentials: [row],
  } as const satisfies Omit<Receipt, 'signature'>)
}
function packet(
  credentials: Credential[],
  signatures: unknown = credentials.map((row) => single(row).signature),
) {
  return seal({ format: portable, keyId, credentials, signatures })
}
async function invalid(value: unknown) {
  await expect(openReceipt(JSON.stringify(value), keys)).rejects.toThrow(
    'INVALID_RECEIPT',
  )
}

it('keeps independent copies usable offline after leaving and discloses only the selected row', async () => {
  const file = issuePortableReceipt(wallet())
  expect(file).toEqual(packet(rows))
  const saved = JSON.stringify(file)
  vi.stubEnv('VERCEL_ENV', undefined)
  vi.stubEnv('CURNUL_RECEIPT_V1_PKCS8', undefined)
  const result = await openReceipt(saved, keys)
  expect(result).toEqual({
    signed: true,
    credentials: rows,
    singles: rows.map(single),
  })
  expect(result.singles![0]).toEqual(result.singles![2])
  for (const [index, copy] of result.singles!.entries()) {
    const raw = JSON.stringify(copy)
    expect(raw).not.toContain(file.signature)
    expect(raw).not.toContain(index === 1 ? first.role : second.role)
    expect(await openReceipt(raw, keys)).toEqual({
      signed: true,
      credentials: [rows[index]],
    })
  }
})

it('requires the pinned production signer and never falls back to an unsigned wallet', () => {
  const issue = () => issuePortableReceipt(wallet())
  vi.stubEnv('VERCEL_ENV', 'preview')
  expect(issue).toThrow('UNAVAILABLE')
  vi.stubEnv('VERCEL_ENV', 'production')
  vi.stubEnv('CURNUL_RECEIPT_V1_PKCS8', '')
  expect(issue).toThrow('UNAVAILABLE')
  vi.stubEnv(
    'CURNUL_RECEIPT_V1_PKCS8',
    generateKeyPairSync('ed25519')
      .privateKey.export({ format: 'der', type: 'pkcs8' })
      .toString('base64'),
  )
  expect(issue).toThrow('UNAVAILABLE')
})

it('rejects empty, mixed-owner, malformed and over-limit rows even if all signatures are valid', async () => {
  for (const credentials of [
    [],
    [first, { ...second, name: 'Someone else' }],
    [{ ...first, version: 0 }],
    [{ ...first, title: 'private-note' }],
    Array<Credential>(51).fill(first),
  ]) {
    expect(() => issuePortableReceipt(wallet(credentials))).toThrow(
      'UNAVAILABLE',
    )
    await invalid(packet(credentials))
  }
})

it('binds row order and the complete set of signatures to the outer receipt', async () => {
  const file = issuePortableReceipt(wallet([first, second]))
  const { signatures } = file
  await invalid({
    ...file,
    credentials: [second, first],
    signatures: [...signatures].reverse(),
  })
  await invalid({ ...file, credentials: [first], signatures: [signatures[0]] })
  await invalid({ ...file, signature: signatures[0] })
  await invalid({ ...file, signature: undefined })
  await invalid({ ...file, keyId: 'unknown' })
  await invalid({ ...file, format: signed })
  await invalid({ ...file, token: 'a'.repeat(64), expires: 1 })
  await invalid({ ...file, source: 'private-note' })
  await expect(
    openReceipt(JSON.stringify(file), Object.create(keys)),
  ).rejects.toThrow('INVALID_RECEIPT')
})

it('verifies every singleton independently and refuses malformed inner lists without partial output', async () => {
  const a = single(first).signature
  const b = single(second).signature
  const pair = [first, second]
  const status = issueStatusReceipt(second, 'a'.repeat(64), 1700000000000)
  for (const signatures of [
    null,
    a,
    [],
    [a],
    [a, b, a],
    [a, a],
    [b, a],
    [a, null],
    [a, b + '\n'],
    [a, 'AAAA'],
    [a, status.signature],
  ])
    await invalid(packet(pair, signatures))
  await invalid(packet([first, { ...second, version: 28 }], [a, b]))
  const reordered = pair.map(({ name, role, version }) => ({
    version,
    role,
    name,
  }))
  const valid = packet(pair)
  expect(
    (
      await openReceipt(
        JSON.stringify({ ...valid, credentials: reordered }),
        keys,
      )
    ).singles,
  ).toEqual(pair.map(single))
})

it('fits 50 maximal multibyte credentials in the offline file limit and preserves every duplicate', async () => {
  const row: Credential = {
    name: '林'.repeat(50),
    role: 'approve',
    version: Number.MAX_SAFE_INTEGER,
  }
  const credentials = Array<Credential>(50).fill(row)
  const raw = JSON.stringify(issuePortableReceipt(wallet(credentials)), null, 2)
  expect(Buffer.byteLength(raw)).toBeLessThanOrEqual(65536)
  const opened = await openReceipt(raw, keys)
  expect(opened.credentials).toEqual(credentials)
  expect(opened.singles).toEqual(Array(50).fill(single(row)))
})

it('leaves legacy unsigned, signed and status files intact without manufacturing portable copies', async () => {
  const status = issueStatusReceipt(first, 'a'.repeat(64), 1700000000000)
  for (const [value, expected] of [
    [first, { signed: false, credentials: [first] }],
    [wallet(), { signed: false, credentials: rows }],
    [issueReceipt(wallet()), { signed: true, credentials: rows }],
    [
      status,
      {
        signed: true,
        credentials: [first],
        status: { token: status.token, expires: status.expires },
      },
    ],
  ])
    expect(await openReceipt(JSON.stringify(value), keys)).toEqual(expected)
})

it('issues a one-row portfolio only from the exact wallet envelope', async () => {
  const bundle = wallet([second])
  for (const value of [
    second,
    { ...bundle, format: signed },
    { ...bundle, token: 'private' },
  ])
    expect(() => issuePortableReceipt(value as Wallet)).toThrow('UNAVAILABLE')
  const file = issuePortableReceipt(bundle)
  expect(file).toEqual(packet([second]))
  expect(await openReceipt(JSON.stringify(file), keys)).toEqual({
    signed: true,
    credentials: [second],
    singles: [single(second)],
  })
  await invalid({ ...file, signatures: undefined })
  await invalid({ ...file, signature: file.signatures[0] })
})

it('retains a verified singleton after exit without reauthorizing the departed account', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'curnul-signed-'))
  try {
    async function account(name: string, invite?: string) {
      const { body, cookie } = await execute(
        {
          name,
          password: randomUUID(),
          ...(invite
            ? { action: 'join', invite }
            : { action: 'register', organization: 'Synthetic exit' }),
        },
        '',
        dir,
      )
      if (!body.ok || !body.workspace || !cookie) throw Error('fixture')
      const { actor, sessionTag } = body.workspace
      return {
        id: actor.id,
        async call(action: string, input: object = {}) {
          const { body } = await execute(
            { action, ...input, actorId: actor.id, sessionTag },
            cookie,
            dir,
          )
          if (!body.ok) throw Error(body.error)
          return body
        },
      }
    }
    const admin = await account('Synthetic owner')
    const member = await account(
      'Synthetic contributor',
      (await admin.call('invite', { role: 'member' })).invite!,
    )
    const selection = []
    for (const role of ['test', 'write']) {
      const item = (
        await member.call('create', {
          title: 'Synthetic ' + role,
          role,
          source: 'Demo ' + role,
          evidence: 'Do not export',
          requestId: randomUUID(),
        })
      ).workspace!.items.find((i) => i.role === role)!
      let ref = {
        id: item.id,
        revision: item.history.length,
        version: item.version,
      }
      for (const [who, action] of [
        [admin, 'verify'],
        [member, 'confirm'],
        [admin, 'grant'],
      ] as const) {
        const result = (await who.call(action, ref)).workspace!.items.find(
          (i) => i.id === item.id,
        )!
        ref = {
          ...ref,
          revision: result.history.length,
          version: result.version,
        }
      }
      selection.push(ref)
    }
    const fields = { portable: true, selection, pilotRevision: 0 }
    await expect(admin.call('wallet', fields)).rejects.toThrow('STALE_VERSION')
    await expect(
      member.call('wallet', { ...fields, portable: 1 }),
    ).rejects.toThrow('INVALID_INPUT')
    const file = (await member.call('wallet', fields)).wallet
    expect(file?.format).toBe('curnul-portable-v1')
    await expect(member.call('wallet', fields)).rejects.toThrow('STALE_VERSION')
    await admin.call('setPilot', { revision: 0, locked: true })
    await expect(member.call('wallet', fields)).rejects.toThrow('PILOT_LOCKED')
    await admin.call(
      'remove',
      memberGuard((await admin.call('state')).workspace!, member.id),
    )
    await expect(member.call('wallet', fields)).rejects.toThrow('UNAUTHORIZED')
    const opened = await openReceipt(JSON.stringify(file), keys)
    expect(opened.singles).toHaveLength(2)
    const single = JSON.stringify(opened.singles![0])
    expect(single).not.toMatch(/Do not export|Demo test|Synthetic test|write/)
    expect((await openReceipt(single, keys)).signed).toBe(true)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
