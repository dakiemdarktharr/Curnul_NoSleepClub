import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  forgetSnapshot,
  recallSnapshot,
  rememberSnapshot,
} from '../server/snapshotCache'
import { access } from '../server/storage'
import { execute } from '../server/service'
import { downloadWorkspace } from '../server/drBlob'

const blob = vi.hoisted(() => ({
  get: vi.fn(),
  head: vi.fn(),
  put: vi.fn(),
  BlobNotFoundError: class extends Error {},
  BlobPreconditionFailedError: class extends Error {},
}))
vi.mock('@vercel/blob', () => blob)

const key = (i: number) =>
  'workspaces/v1/dev/' + i.toString(16).padStart(20, '0') + '.sqlite'
const tokenName = 'BLOB_READ_WRITE_TOKEN'
const tag = 'version-a'
const limit = 4 * 1024 * 1024
beforeEach(() => {
  vi.stubEnv('VERCEL', '1')
  vi.stubEnv('VERCEL_ENV', 'preview')
  vi.stubEnv(tokenName, randomUUID())
  vi.stubEnv('CURNUL_SNAPSHOT_CACHE', undefined)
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
  vi.resetAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  expect(outbound).toBe(0)
})

it('isolates copies by token, environment and exact workspace and forgets only the requested snapshot', () => {
  const payload = Buffer.from('synthetic payload')
  const initial = Buffer.from(payload)
  const token = process.env[tokenName]
  const read = () => recallSnapshot(key(1), tag, payload.length)
  rememberSnapshot(key(1), tag, payload)
  payload.fill(0)
  expect(read()).toEqual(initial)
  read()!.fill(0)
  expect(read()).toEqual(initial)
  expect(recallSnapshot(key(2), tag, payload.length)).toBeUndefined()
  vi.stubEnv('VERCEL_ENV', 'production')
  expect(read()).toBeUndefined()
  vi.stubEnv('VERCEL_ENV', 'preview')
  vi.stubEnv(tokenName, randomUUID())
  expect(read()).toBeUndefined()
  rememberSnapshot(key(1), tag, payload)
  expect(read()).toEqual(payload)
  forgetSnapshot(key(1))
  expect(read()).toBeUndefined()
  vi.stubEnv(tokenName, token)
  expect(read()).toEqual(initial)
  forgetSnapshot(key(1))
  expect(read()).toBeUndefined()
})

it('rejects invalid entries, mismatches and previously superseded versions', () => {
  const payload = Buffer.alloc(512, 1)
  for (const invalid of ['', '  ']) {
    rememberSnapshot(invalid, tag, payload)
    expect(recallSnapshot(invalid, tag, payload.length)).toBeUndefined()
    rememberSnapshot(key(1), invalid, payload)
    expect(recallSnapshot(key(1), invalid, payload.length)).toBeUndefined()
  }
  for (const size of [0, limit + 1]) {
    rememberSnapshot(key(1), tag, Buffer.alloc(size))
    expect(recallSnapshot(key(1), tag, size)).toBeUndefined()
  }
  rememberSnapshot(key(1), tag, payload)
  expect(recallSnapshot(key(1), tag, 513)).toBeUndefined()
  expect(recallSnapshot(key(1), tag, 512)).toBeUndefined()
  rememberSnapshot(key(1), tag, payload)
  rememberSnapshot(key(1), 'version-b', Buffer.alloc(512, 2))
  expect(recallSnapshot(key(1), 'version-b', 512)).toEqual(Buffer.alloc(512, 2))
  expect(recallSnapshot(key(1), tag, 512)).toBeUndefined()
  expect(recallSnapshot(key(1), 'version-b', 512)).toBeUndefined()
  for (const value of ['', ' ', undefined]) {
    vi.stubEnv(tokenName, value)
    rememberSnapshot(key(1), tag, payload)
    expect(recallSnapshot(key(1), tag, 512)).toBeUndefined()
  }
})

it('expires after exactly fifteen seconds even if a recent hit moved the entry to the front', () => {
  const now = Date.now()
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now)
  rememberSnapshot(key(1), tag, Buffer.from('a'))
  clock.mockReturnValue(now + 14999)
  expect(recallSnapshot(key(1), tag, 1)).toEqual(Buffer.from('a'))
  rememberSnapshot(key(2), tag, Buffer.from('b'))
  clock.mockReturnValue(now + 15000)
  expect(recallSnapshot(key(1), tag, 1)).toBeUndefined()
  expect(recallSnapshot(key(2), tag, 1)).toEqual(Buffer.from('b'))
})

it('evicts least recently used payloads at eight MiB and also bounds small entries', () => {
  for (const i of [1, 2]) rememberSnapshot(key(i), tag, Buffer.alloc(limit, i))
  expect(recallSnapshot(key(1), tag, limit)?.[0]).toBe(1)
  rememberSnapshot(key(3), tag, Buffer.from('c'))
  expect(recallSnapshot(key(2), tag, limit)).toBeUndefined()
  expect(recallSnapshot(key(1), tag, limit)?.[0]).toBe(1)
  forgetSnapshot(key(1))
  for (let i = 4; i <= 131; i++) rememberSnapshot(key(i), tag, Buffer.from('x'))
  expect(recallSnapshot(key(3), tag, 1)).toBeUndefined()
  expect(recallSnapshot(key(4), tag, 1)).toEqual(Buffer.from('x'))
})

// Only the Blob transport is simulated. Each request still opens a new
// SQLite database and runs normal session, transaction and retry checks.
async function register() {
  const origin = { path: '', etag: '', bytes: Buffer.alloc(0) }
  let version = 0
  const metadata = () => ({
    pathname: origin.path,
    etag: origin.etag,
    size: origin.bytes.length,
  })
  blob.head.mockImplementation(async (path: string) => {
    if (path !== origin.path) throw new blob.BlobNotFoundError()
    return metadata()
  })
  blob.get.mockImplementation(async (path: string) => {
    if (path !== origin.path) throw new blob.BlobNotFoundError()
    return {
      statusCode: 200,
      blob: metadata(),
      stream: new Response(Buffer.from(origin.bytes)).body,
    }
  })
  blob.put.mockImplementation(
    async (
      path: string,
      payload: Buffer,
      options: { ifMatch?: string; allowOverwrite: boolean },
    ) => {
      if (
        version &&
        (path !== origin.path ||
          options.ifMatch !== origin.etag ||
          !options.allowOverwrite)
      )
        throw new blob.BlobPreconditionFailedError()
      if (!version && (options.ifMatch || options.allowOverwrite))
        throw Error('Invalid create')
      origin.path = path
      origin.etag = 'origin-' + ++version
      origin.bytes = Buffer.from(payload)
      return { pathname: path, etag: origin.etag }
    },
  )
  const { cookie, body } = await execute({
    action: 'register',
    name: 'Synthetic',
    organization: 'Cache tests',
    password: randomUUID(),
  })
  if (!body.ok || !cookie || !body.workspace) throw Error('Registration failed')
  const { actor, code, sessionTag } = body.workspace
  const state = async () => (await execute({ action: 'state' }, cookie)).body
  const invite = () =>
    execute(
      { action: 'invite', actorId: actor.id, sessionTag, role: 'member' },
      cookie,
    )
  expect(origin.path).toBe('workspaces/v1/dev/' + code + '.sqlite')
  vi.clearAllMocks()
  return { origin, state, invite, metadata, code }
}

it('checks the origin before every warm open, verifies reads at release, and conditions writes on the exact ETag', async () => {
  const { origin, state, invite } = await register()
  expect(await state()).toMatchObject({
    ok: true,
    workspace: { activeInviteCount: 0 },
  })
  expect(blob.head).toHaveBeenCalledTimes(2)
  expect(blob.get).not.toHaveBeenCalled()
  const previous = origin.etag
  await invite()
  expect(blob.head).toHaveBeenCalledTimes(3)
  expect(blob.put).toHaveBeenCalledExactlyOnceWith(
    origin.path,
    expect.any(Buffer),
    expect.objectContaining({
      access: 'private',
      allowOverwrite: true,
      ifMatch: previous,
    }),
  )
  expect(blob.head.mock.invocationCallOrder[2]).toBeLessThan(
    blob.put.mock.invocationCallOrder[0],
  )
  expect(origin.etag).not.toBe(previous)
  expect(await state()).toMatchObject({
    ok: true,
    workspace: { activeInviteCount: 1 },
  })
  expect(blob.head).toHaveBeenCalledTimes(5)
  expect(blob.get).not.toHaveBeenCalled()
})

it('downloads a different same-sized version on each cold read and never promotes unconfirmed bytes', async () => {
  const { origin, state } = await register()
  origin.etag = 'different'
  await state()
  await state()
  expect(blob.head).toHaveBeenCalledTimes(4)
  expect(blob.get).toHaveBeenCalledTimes(2)
  expect(blob.get).toHaveBeenCalledWith(
    origin.path,
    expect.objectContaining({ access: 'private', useCache: false }),
  )
  expect(blob.put).not.toHaveBeenCalled()
})

it('bypasses the cache when disabled, including after a successful write', async () => {
  const { state, invite } = await register()
  vi.stubEnv('CURNUL_SNAPSHOT_CACHE', 'off')
  await state()
  await invite()
  vi.stubEnv('CURNUL_SNAPSHOT_CACHE', undefined)
  await state()
  expect(blob.get).toHaveBeenCalledTimes(3)
  expect(blob.put).toHaveBeenCalledTimes(1)
})

it('never opens cached state after deletion or an invalid metadata response', async () => {
  const { origin, metadata, code } = await register()
  const read = vi.fn(async () => 'should not run')
  blob.head.mockRejectedValueOnce(new blob.BlobNotFoundError())
  await expect(access(code, false, read)).rejects.toThrow('INVALID_LOGIN')
  expect(
    recallSnapshot(origin.path, origin.etag, origin.bytes.length),
  ).toBeUndefined()
  rememberSnapshot(origin.path, origin.etag, origin.bytes)
  blob.head.mockResolvedValueOnce({ ...metadata(), pathname: key(7) })
  await expect(access(code, false, read)).rejects.toThrow('INVALID_METADATA')
  expect(read).not.toHaveBeenCalled()
  expect(blob.get).not.toHaveBeenCalled()
  expect(
    recallSnapshot(origin.path, origin.etag, origin.bytes.length),
  ).toBeUndefined()
})

it.each([{ pathname: key(7) }, { etag: '  ' }, { etag: undefined }])(
  'does not remember a put with invalid origin confirmation %o',
  async (invalid) => {
    const { invite, state, origin } = await register()
    const publish = blob.put.getMockImplementation()!
    blob.put.mockImplementationOnce(async (...args) => ({
      ...(await publish(...args)),
      ...invalid,
    }))
    await invite()
    expect(blob.get).not.toHaveBeenCalled()
    expect(await state()).toMatchObject({
      ok: true,
      workspace: { activeInviteCount: 1 },
    })
    expect(blob.get).toHaveBeenCalledTimes(1)
    expect(
      recallSnapshot(origin.path, origin.etag, origin.bytes.length),
    ).toBeUndefined()
  },
)

it('downloads and verifies the actual Blob for an offline backup even on a warm worker', async () => {
  const { code, origin } = await register()
  const bytes = await downloadWorkspace(code, 'dev')
  expect(bytes.equals(origin.bytes)).toBe(true)
  expect(blob.get).toHaveBeenCalledTimes(1)
  expect(blob.head).toHaveBeenCalledTimes(2)
})

it('discards a warm response if another replica revokes the session during final verification', async () => {
  const { state, origin, metadata } = await register()
  const dir = await mkdtemp(join(tmpdir(), 'curnul-cache-'))
  try {
    const path = join(dir, 'revoked.sqlite')
    await writeFile(path, origin.bytes)
    const db = new DatabaseSync(path)
    try {
      expect(db.prepare('DELETE FROM sessions').run().changes).toBe(1)
    } finally {
      db.close()
    }
    const revoked = await readFile(path)
    expect(revoked.length).toBe(origin.bytes.length)
    blob.head
      .mockResolvedValueOnce(metadata())
      .mockImplementationOnce(async () => {
        origin.etag = 'revoked'
        origin.bytes = revoked
        return metadata()
      })
    expect(await state()).toEqual({ ok: true, workspace: null })
    expect(blob.head).toHaveBeenCalledTimes(4)
    expect(blob.get).toHaveBeenCalledTimes(1)
    expect(blob.get.mock.invocationCallOrder[0]).toBeGreaterThan(
      blob.head.mock.invocationCallOrder[2],
    )
    expect(blob.put).not.toHaveBeenCalled()
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

it('evicts a rejected conditional write and redownloads the original workspace without the losing invitation', async () => {
  const { state, invite } = await register()
  blob.put.mockRejectedValueOnce(new blob.BlobPreconditionFailedError())
  await expect(invite()).rejects.toThrow('CONFLICT')
  expect(blob.get).not.toHaveBeenCalled()
  expect(await state()).toMatchObject({
    ok: true,
    workspace: { activeInviteCount: 0 },
  })
  expect(blob.get).toHaveBeenCalledTimes(1)
})
