import { generateKeyPairSync, randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it, expect, vi } from 'vitest'
import { execute } from '../server/service'
import { openReceipt } from '../shared/receipt'
import { receiptKeys } from '../shared/receiptKeys'

vi.mock('../shared/receiptKeys.js', () => ({
  currentReceiptKey: 'qa-only',
  receiptKeys: {},
}))
it('authorizes checks in the issuing workspace only and never returns an unrelated projection', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pass-check-'))
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  Object.assign(receiptKeys, {
    'qa-only': publicKey
      .export({ format: 'der', type: 'spki' })
      .toString('base64'),
  })
  vi.stubEnv('VERCEL_ENV', 'production')
  vi.stubEnv(
    'CURNUL_RECEIPT_V1_PKCS8',
    privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'),
  )
  const session = async (name: string, invite?: string) => {
    const start = await execute(
      {
        name,
        password: randomUUID(),
        ...(invite
          ? { action: 'join', invite }
          : { action: 'register', organization: 'Demo' }),
      },
      '',
      dir,
    )
    if (!start.body.ok || !start.body.workspace || !start.cookie)
      throw Error('session')
    const { actor, sessionTag } = start.body.workspace
    return async (action: string, args: object = {}) => {
      const r = await execute(
        { action, actorId: actor.id, sessionTag, ...args },
        start.cookie,
        dir,
      )
      if (!r.body.ok) throw Error(r.body.error)
      return r.body
    }
  }
  try {
    const owner = await session('Demo owner')
    const author = await session(
      'Demo author',
      (await owner('invite', { role: 'member' })).invite,
    )
    const viewer = await session(
      'Demo viewer',
      (await owner('invite', { role: 'viewer' })).invite,
    )
    const other = await session('Demo peer')
    const outside = await session(
      'Another viewer',
      (await other('invite', { role: 'viewer' })).invite,
    )
    const w = (
      await author('create', {
        title: 'Sample',
        source: 'Internal source',
        evidence: 'Hidden',
        role: 'write',
      })
    ).workspace!
    const id = w.items[0].id
    const ref = (revision: number) => ({ id, version: 1, revision })
    await owner('verify', ref(1))
    await owner('grant', ref(2))
    await author('confirm', ref(3))
    await expect(
      author('issueStatus', { ...ref(4), pilotRevision: 0 }),
    ).rejects.toThrow('INVALID_STATE')
    await author('share', ref(4))
    const fields = { ...ref(5), pilotRevision: 0 }
    await expect(
      author('issueStatus', { ...fields, token: 'client' }),
    ).rejects.toThrow('INVALID_INPUT')
    const r = await author('issueStatus', fields)
    expect(Object.keys(r.wallet!).sort()).toEqual([
      'credentials',
      'expires',
      'format',
      'keyId',
      'signature',
      'token',
    ])
    const pass = await openReceipt(JSON.stringify(r.wallet), receiptKeys)
    const { token, expires } = pass.status!
    expect(JSON.stringify(r.workspace).includes(token)).toBe(false)
    await expect(
      viewer('checkStatus', { token, sessionTag: 'wrong' }),
    ).rejects.toThrow('UNAUTHORIZED')
    await expect(
      viewer('checkStatus', { token, credentials: pass.credentials }),
    ).rejects.toThrow('INVALID_INPUT')
    const check = () => viewer('checkStatus', { token })
    const active = {
      ok: true,
      workspace: null,
      statusCheck: {
        credential: pass.credentials[0],
        expires,
        checkedAt: expect.any(Number),
      },
    }
    expect(await check()).toEqual(active)
    for (const who of [outside, author, owner])
      expect(await who('checkStatus', { token })).toEqual({
        ok: true,
        workspace: null,
        statusCheck: null,
      })
    vi.stubEnv('CURNUL_RECEIPT_V1_PKCS8', '')
    await expect(
      author('issueStatus', { ...ref(6), pilotRevision: 0 }),
    ).rejects.toThrow('UNAVAILABLE')
    expect(await check()).toEqual(active)
    await author('unshare', ref(6))
    await author('share', ref(7))
    expect(await check()).toEqual({
      ok: true,
      workspace: null,
      statusCheck: null,
    })
    expect(
      (await openReceipt(JSON.stringify(r.wallet), receiptKeys)).signed,
    ).toBe(true)
  } finally {
    vi.unstubAllEnvs()
    await rm(dir, { recursive: true, force: true })
  }
}, 30000)
