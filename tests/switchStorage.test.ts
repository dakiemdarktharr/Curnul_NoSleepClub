import { randomBytes, randomUUID } from 'node:crypto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { execute, federatedLogin } from '../server/service'
import { withWorkspaceQueue } from '../server/queue'
import { RejectedWrite } from '../server/storage'
import { memberGuard } from './memberGuard'

const blob = vi.hoisted(() => ({
  get: vi.fn(),
  head: vi.fn(),
  put: vi.fn(),
  BlobNotFoundError: class extends Error {},
  BlobPreconditionFailedError: class extends Error {},
}))
vi.mock('@vercel/blob', () => blob)

type Snapshot = { bytes: Buffer; etag: string }
const store = new Map<string, Snapshot>()
const writes: string[] = []
const reads: string[] = []
const key = (code: string) => 'workspaces/v1/dev/' + code + '.sqlite'
type Fault = 'before' | 'after' | 'reject' | Snapshot
const faults = new Map<string, Fault[]>()

beforeEach(() => {
  vi.stubEnv('VERCEL', '1')
  vi.stubEnv('VERCEL_ENV', 'preview')
  vi.stubEnv('BLOB_READ_WRITE_TOKEN', randomUUID())
  vi.stubGlobal(
    'fetch',
    vi.fn(() => {
      throw Error('Unexpected network request')
    }),
  )
  store.clear()
  faults.clear()
  function metadata(pathname: string) {
    const current = store.get(pathname)
    if (!current) throw new blob.BlobNotFoundError()
    return { pathname, size: current.bytes.length, etag: current.etag }
  }
  blob.head.mockImplementation(async (path: string) => {
    reads.push(path)
    return metadata(path)
  })
  blob.get.mockImplementation(async (path: string) => ({
    statusCode: 200,
    blob: metadata(path),
    stream: new Response(Buffer.from(store.get(path)!.bytes)).body,
  }))
  blob.put.mockImplementation(
    async (
      path: string,
      bytes: Buffer,
      options: { ifMatch?: string; allowOverwrite: boolean },
    ) => {
      writes.push(path)
      const current = store.get(path)
      const fault = faults.get(path)?.shift()
      if (fault === 'before') throw Error('UNAVAILABLE')
      if (fault === 'reject')
        store.set(path, { bytes: current!.bytes, etag: randomUUID() })
      if (typeof fault === 'object') store.set(path, fault)
      if (
        options.allowOverwrite !== store.has(path) ||
        options.ifMatch !== store.get(path)?.etag
      )
        throw new blob.BlobPreconditionFailedError()
      store.set(path, { bytes: Buffer.from(bytes), etag: randomUUID() })
      if (fault === 'after') throw Error('UNAVAILABLE')
      return metadata(path)
    },
  )
})
afterEach(() => {
  const outbound = vi.mocked(fetch).mock.calls.length
  vi.resetAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  expect(outbound).toBe(0)
})

async function state(cookie: string) {
  const { body } = await execute({ action: 'state' }, cookie)
  if (!body.ok) throw Error('State failed')
  return body.workspace
}
async function active(cookie: string) {
  const view = await state(cookie)
  if (!view) throw Error('Expected an active session')
  return view
}
async function owner(organization: string) {
  const { cookie, body } = await execute({
    action: 'register',
    organization,
    name: 'Owner',
    password: randomUUID(),
  })
  if (!body.ok || !body.workspace || !cookie) throw Error('Registration failed')
  return { cookie, code: body.workspace.code, path: key(body.workspace.code) }
}
function resetTraffic() {
  writes.length = reads.length = 0
}

async function setup() {
  const a = await owner('Sample Alpha'),
    b = await owner('Sample Beta')
  const issuer = 'https://issuer.example.invalid',
    clientId = 'synthetic-client',
    sub = 'shared-subject'
  vi.stubEnv(
    'CURNUL_OIDC_CONFIG',
    JSON.stringify({
      issuer,
      clientId,
      appOrigin: 'https://app.example.invalid',
      authorize: issuer + '/authorize',
      token: issuer + '/token',
      jwks: issuer + '/keys',
      clientSecret: randomBytes(24).toString('hex'),
      flowKey: randomBytes(32).toString('hex'),
      workspaces: [
        {
          workspace: a.code,
          staff: [{ sub, name: 'Alpha Member', role: 'member' }],
        },
        {
          workspace: b.code,
          staff: [{ sub, name: 'Beta Observer', role: 'viewer' }],
        },
      ],
    }),
  )
  const login = (code: string) =>
    federatedLogin(issuer, clientId, sub, undefined, code)
  const sid = await login(a.code),
    sibling = await login(a.code),
    target = await login(b.code)
  const member = await active(sid)
  const input = {
    action: 'switchWorkspace',
    actorId: member.actor.id,
    sessionTag: member.sessionTag,
    workspace: b.code,
  }
  resetTraffic()
  return { a, b, sid, sibling, target, member, move: () => execute(input, sid) }
}

async function checkLogs(a: string, b: string, exits: number, entries: number) {
  for (const [cookie, action, count] of [
    [a, 'switchWorkspaceOut', exits],
    [b, 'switchWorkspaceIn', entries],
  ] as const) {
    const audit = (await active(cookie)).audit.filter(
      (row) => row.action === action,
    )
    expect(audit).toHaveLength(count)
    for (const row of audit)
      expect(row).toMatchObject({ actor: 'staff', target: '' })
  }
}

// Stage a competing commit using the actual service, then make that version
// visible only at the first conditional write of the switch.
async function race(path: string, change: () => Promise<unknown>) {
  const previous = store.get(path)!
  await change()
  const winner = store.get(path)!
  expect(winner.etag).not.toBe(previous.etag)
  store.set(path, previous)
  faults.set(path, [winner])
  resetTraffic()
}

it('retries each rejected write independently and returns only the newly authorized view', async () => {
  const { a, b, sid, sibling, target, member, move } = await setup()
  const admin = await active(b.cookie)
  const id = (await active(target)).actor.id
  await race(b.path, () =>
    execute(
      {
        action: 'setRole',
        actorId: admin.actor.id,
        sessionTag: admin.sessionTag,
        ...memberGuard(admin, id),
        role: 'member',
      },
      b.cookie,
    ),
  )
  faults.set(a.path, ['reject'])
  const result = await move()
  expect(writes).toEqual([a.path, a.path, b.path, b.path])
  expect(reads).toEqual(writes)
  if (!result.cookie) throw Error('Missing session')
  const view = await active(result.cookie)
  expect(result.body).toEqual({ ok: true, workspace: view })
  expect(view.actor).toMatchObject({ id, role: 'member' })
  expect(view.sessions).toHaveLength(1)
  expect(view.sessions[0].expires).toBeLessThanOrEqual(
    member.sessions.find((s) => s.current)!.expires,
  )
  for (const hidden of [
    a.code,
    member.actor.id,
    member.actor.name,
    'Sample Alpha',
    'shared-subject',
  ])
    expect(JSON.stringify(result.body).includes(hidden)).toBe(false)
  expect(await state(sid)).toBeNull()
  expect(await state(target)).toBeNull()
  expect((await active(sibling)).actor).toEqual(member.actor)
  await checkLogs(a.cookie, b.cookie, 1, 1)
}, 15000)

it('stops at the source when another replica has revoked the switching session', async () => {
  const { a, b, sid, sibling, member, move } = await setup()
  await race(a.path, () =>
    execute(
      {
        action: 'logout',
        actorId: member.actor.id,
        sessionTag: member.sessionTag,
      },
      sid,
    ),
  )
  await expect(move()).rejects.toThrow(/^UNAUTHORIZED$/)
  expect(reads).toEqual([a.path, a.path])
  expect(writes).toEqual([a.path])
  expect(await state(sid)).toBeNull()
  expect((await active(sibling)).actor).toEqual(member.actor)
  await checkLogs(a.cookie, b.cookie, 0, 0)
}, 15000)

it('reopens the destination and honors removal without consuming the source twice', async () => {
  const { a, b, sid, target, move } = await setup()
  const admin = await active(b.cookie)
  const id = (await active(target)).actor.id
  await race(b.path, () =>
    execute(
      {
        action: 'remove',
        actorId: admin.actor.id,
        sessionTag: admin.sessionTag,
        ...memberGuard(admin, id),
      },
      b.cookie,
    ),
  )
  await expect(move()).rejects.toThrow(/^FORBIDDEN$/)
  expect(reads).toEqual([a.path, b.path, b.path])
  expect(writes).toEqual([a.path, b.path])
  expect(await state(sid)).toBeNull()
  expect(await state(target)).toBeNull()
  expect((await active(b.cookie)).federatedIds).toEqual([])
  await checkLogs(a.cookie, b.cookie, 1, 0)
}, 15000)

for (const source of [true, false]) {
  const scope = source ? 'source' : 'destination'
  for (const fault of ['before', 'after', 'reject'] as const) {
    it(
      scope + ' failure: ' + fault + ' (bounded conditional retries only)',
      async () => {
        const { a, b, sid, sibling, target, move } = await setup()
        const path = source ? a.path : b.path
        const attempts = fault === 'reject' ? 4 : 1
        faults.set(path, Array(attempts).fill(fault))
        const error = !source
          ? 'FORBIDDEN'
          : fault === 'reject'
            ? 'CONFLICT'
            : 'UNAVAILABLE'
        const failure = move()
        await expect(failure).rejects.toThrow(new RegExp('^' + error + '$'))
        await expect(failure).rejects.not.toBeInstanceOf(RejectedWrite)
        expect(writes).toEqual([
          ...(source ? [] : [a.path]),
          ...Array(attempts).fill(path),
        ])
        expect(reads).toEqual(writes)
        const consumed = !source || fault === 'after'
        const entered = !source && fault === 'after'
        expect((await state(sid)) === null).toBe(consumed)
        expect((await active(sibling)).sessions).toHaveLength(consumed ? 1 : 2)
        expect((await active(target)).sessions).toHaveLength(entered ? 2 : 1)
        await checkLogs(a.cookie, b.cookie, Number(consumed), Number(entered))
        if (consumed) await expect(move()).rejects.toThrow(/^UNAUTHORIZED$/)
      },
      15000,
    )
  }
}

it('charges source queueing and processing to the same 24 second destination budget', async () => {
  const { a, b, move } = await setup()
  const clock = vi.spyOn(performance, 'now').mockReturnValue(100)
  const timeout = vi.spyOn(AbortSignal, 'timeout')
  const put = blob.put.getMockImplementation()!
  blob.put.mockImplementationOnce(async (...args) => {
    const result = await put(...args)
    clock.mockReturnValue(23_100)
    return result
  })
  faults.set(b.path, ['reject'])
  try {
    let release!: () => void
    const wait = new Promise<void>((resolve) => {
      release = resolve
    })
    const busy = withWorkspaceQueue('remote:dev:' + a.code, () => wait)
    const pending = move()
    clock.mockReturnValue(10100)
    release()
    await busy
    await expect(pending).rejects.toThrow(/^FORBIDDEN$/)
    expect(timeout.mock.calls.map(([ms]) => ms)).toEqual([14000, 1000])
    expect(writes).toEqual([a.path, b.path])
    expect(reads).toEqual(writes)
  } finally {
    timeout.mockRestore()
    clock.mockRestore()
  }
  await checkLogs(a.cookie, b.cookie, 1, 0)
}, 15000)
