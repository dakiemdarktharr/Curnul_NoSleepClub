import { memberGuard } from './memberGuard'
import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'

// Only the remote object store is shared. SQLite, authentication, transaction
// handling, queue admission, and conflict retries all run through the service.
const blob = vi.hoisted(() => ({
  get: vi.fn(),
  head: vi.fn(),
  put: vi.fn(),
  BlobPreconditionFailedError: class extends Error {},
  BlobNotFoundError: class extends Error {},
}))
vi.mock('@vercel/blob', () => blob)

type Execute = typeof import('../server/service').execute
type Result = Awaited<ReturnType<Execute>>
type Input = Record<string, unknown>
type Lane = 'first' | 'second'
const lane = new AsyncLocalStorage<Lane>()
let first: Execute, second: Execute

beforeAll(async () => {
  vi.resetModules()
  first = (await import('../server/service')).execute
  const queue = (await import('../server/queue')).withWorkspaceQueue
  vi.resetModules()
  second = (await import('../server/service')).execute
  expect(first).not.toBe(second)
  expect(queue).not.toBe((await import('../server/queue')).withWorkspaceQueue)
})

function gate() {
  let open!: () => void
  const wait = new Promise<void>((resolve) => {
    open = resolve
  })
  return { wait, open }
}

let generation: number
let pending: ReturnType<typeof barrier> | undefined
function barrier() {
  const both = gate(),
    published = gate()
  const arrivals = new Map<Lane, string | undefined>()
  const reads: Record<Lane, number[]> = { first: [], second: [] }
  const conflicts: Lane[] = []
  return { both, published, arrivals, reads, conflicts }
}

beforeEach(() => {
  vi.stubEnv('VERCEL', '1')
  vi.stubEnv('VERCEL_ENV', 'test')
  vi.stubEnv('BLOB_READ_WRITE_TOKEN', 'synthetic-test-only')
  vi.stubGlobal(
    'fetch',
    vi.fn(() => {
      throw Error('Unexpected network request')
    }),
  )
  generation = 0
  let bytes: Buffer
  let path: string
  const tag = () => 'version-' + generation
  blob.head.mockImplementation(async (pathname: string) => {
    if (pathname !== path) throw new blob.BlobNotFoundError()
    // A warm replica may not download the bytes. Every transaction must
    // still obtain its version from the origin before reaching PUT.
    const side = lane.getStore()
    if (side && pending) pending.reads[side].push(generation)
    return { pathname, size: bytes.length, etag: tag() }
  })
  blob.get.mockImplementation(async (pathname: string) => {
    if (pathname !== path) throw new blob.BlobNotFoundError()
    return {
      statusCode: 200,
      blob: { pathname, size: bytes.length },
      stream: new Response(Buffer.from(bytes)).body,
    }
  })
  blob.put.mockImplementation(
    async (
      key: string,
      payload: Buffer,
      options: { ifMatch?: string; allowOverwrite: boolean },
    ) => {
      const side = lane.getStore()
      const race = pending
      // Neither candidate publishes until *both* independent transactions have
      // reached PUT. Linearize the first, then reject the stale second candidate.
      if (race && side && !race.arrivals.has(side)) {
        race.arrivals.set(side, options.ifMatch)
        if (race.arrivals.size === 2) race.both.open()
        await race.both.wait
        if (side === 'second') await race.published.wait
      }
      if (generation === 0) {
        if (options.allowOverwrite || options.ifMatch !== undefined)
          throw Error('Invalid creation')
        path = key
      } else {
        if (key !== path || !options.allowOverwrite || !options.ifMatch)
          throw Error('Unconditional overwrite')
        if (options.ifMatch !== tag()) {
          if (side && race) race.conflicts.push(side)
          throw new blob.BlobPreconditionFailedError()
        }
      }
      bytes = Buffer.from(payload)
      generation++
      if (side === 'first') race?.published.open()
      return { pathname: path, etag: tag() }
    },
  )
})
afterEach(() => {
  const outbound = vi.mocked(fetch).mock.calls.length
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.resetAllMocks()
  expect(outbound).toBe(0)
})

function workspace(result: Result) {
  if (!result.body.ok || !result.body.workspace)
    throw Error('Expected a workspace')
  return result.body.workspace
}

async function client(
  input: Input = { action: 'register', name: 'Owner', organization: 'Demo' },
) {
  const login = await first({ ...input, password: randomUUID() })
  const { actor, sessionTag } = workspace(login)
  if (!login.cookie) throw Error('No session')
  return {
    id: actor.id,
    call: (execute: Execute, body: Input) =>
      execute({ ...body, actorId: actor.id, sessionTag }, login.cookie),
    state: async () =>
      workspace(await first({ action: 'state' }, login.cookie)),
  }
}

async function member(owner: Awaited<ReturnType<typeof client>>) {
  const invite = await owner.call(first, { action: 'invite', role: 'member' })
  if (!invite.body.ok || !invite.body.invite) throw Error('No invite')
  return client({
    action: 'join',
    name: 'Contributor',
    invite: invite.body.invite,
  })
}

function create(source: string) {
  return {
    action: 'create',
    title: 'Synthetic case',
    source,
    role: 'write',
    evidence: 'Example',
    requestId: randomUUID(),
  }
}

async function compete(
  winner: () => Promise<Result>,
  other: () => Promise<Result>,
  replayed: boolean | 'read-only',
) {
  const start = generation
  const race = (pending = barrier())
  // A single accidentally shared queue cannot pass the barrier. Bound failure
  // time and release both waits so test cleanup never strands a transaction.
  const timeout = setTimeout(() => {
    race.both.open()
    race.published.open()
  }, 8000)
  try {
    const [accepted, challenger] = await Promise.allSettled([
      lane.run('first', winner),
      lane.run('second', other),
    ])
    expect(race.arrivals.get('first')).toBe('version-' + start)
    expect(race.arrivals.get('second')).toBe('version-' + start)
    expect(race.reads.first).toEqual([start])
    // A deduplicated retry makes no write and verifies the ETag again
    // before releasing the read-only response.
    const expected = replayed ? [start, start + 1] : [start]
    if (replayed === 'read-only') expected.push(start + 1)
    expect(race.reads.second).toEqual(expected)
    expect(race.conflicts).toEqual(['second'])
    if (accepted.status === 'rejected') throw accepted.reason
    expect(accepted.value.body.ok).toBe(true)
    return challenger
  } finally {
    clearTimeout(timeout)
    pending = undefined
  }
}

it(
  'retains competing creates from the same ETag by replaying only the rejected request',
  { timeout: 20000 },
  async () => {
    const owner = await client()
    const one = create('A'),
      two = create('B')
    const start = generation
    const result = await compete(
      () => owner.call(first, one),
      () => owner.call(second, two),
      true,
    )
    if (result.status === 'rejected') throw result.reason
    expect(
      workspace(result.value)
        .items.map((i) => i.source)
        .sort(),
    ).toEqual(['A', 'B'])
    expect((await owner.state()).items.map((i) => i.source).sort()).toEqual([
      'A',
      'B',
    ])
    expect(generation).toBe(start + 2)
  },
)

it(
  'deduplicates concurrent copies of one request without publishing another audit event',
  { timeout: 20000 },
  async () => {
    const owner = await client()
    const request = create('Duplicate')
    const start = generation
    const result = await compete(
      () => owner.call(first, request),
      () => owner.call(second, request),
      'read-only',
    )
    if (result.status === 'rejected') throw result.reason
    const { items } = await owner.state()
    expect(items).toHaveLength(1)
    expect(items[0].history.map((e) => e.action)).toEqual(['create'])
    expect(workspace(result.value).items[0].id).toBe(items[0].id)
    expect(generation).toBe(start + 1)
  },
)

it(
  'does not publish a competing decision on the same review revision',
  { timeout: 20000 },
  async () => {
    const owner = await client()
    const author = await member(owner)
    const item = workspace(await author.call(first, create('Review'))).items[0]
    const ref = {
      id: item.id,
      version: item.version,
      revision: item.history.length,
    }
    const alternative = { action: 'decline', ...ref, requestId: randomUUID() }
    const result = await compete(
      () =>
        owner.call(first, {
          action: 'verify',
          ...ref,
          requestId: randomUUID(),
        }),
      () => owner.call(second, alternative),
      false,
    )
    expect(result.status).toBe('rejected')
    if (result.status === 'rejected')
      expect(result.reason.message).toBe('CONFLICT')
    await expect(owner.call(second, alternative)).rejects.toThrow(
      'STALE_VERSION',
    )
    const record = (await owner.state()).items[0]
    expect(record.state).toBe('verified')
    expect(record.history.map((e) => e.action)).toEqual(['create', 'verify'])
  },
)

it(
  'reauthorizes against a committed account removal before replaying the losing create',
  { timeout: 20000 },
  async () => {
    const owner = await client()
    const author = await member(owner)
    const guard = memberGuard(await owner.state(), author.id)
    const start = generation
    const result = await compete(
      () => owner.call(first, { action: 'remove', ...guard }),
      () => author.call(second, create('Discarded')),
      true,
    )
    expect(result.status).toBe('rejected')
    if (result.status === 'rejected')
      expect(result.reason.message).toBe('UNAUTHORIZED')
    const state = await owner.state()
    expect(state.items).toHaveLength(0)
    expect(state.audit.filter((e) => e.action === 'remove')).toHaveLength(1)
    expect(generation).toBe(start + 1)
  },
)

it.each(['remove', 'setRole'])(
  'rejects a stale %s after another replica commits new work',
  async (action) => {
    const owner = await client()
    const author = await member(owner)
    const guard = memberGuard(await owner.state(), author.id)
    const command = {
      action,
      ...guard,
      ...(action === 'setRole' ? { role: 'viewer' } : {}),
    }
    const before = generation
    const result = await compete(
      () => author.call(first, create('New work')),
      () => owner.call(second, command),
      false,
    )
    expect(result.status).toBe('rejected')
    if (result.status === 'rejected')
      expect(result.reason.message).toBe('CONFLICT')
    await expect(owner.call(second, command)).rejects.toThrow('STALE_VERSION')
    const state = await owner.state()
    expect(memberGuard(state, author.id).expectedAccess).not.toBe(
      guard.expectedAccess,
    )
    expect(state.items).toHaveLength(1)
    expect(state.audit.some((event) => event.action === action)).toBe(false)
    expect((await author.state()).actor.role).toBe('member')
    expect(generation).toBe(before + 1)
  },
  20000,
)

const lock = { action: 'setPilot', locked: true, revision: 0 }
it(
  'replays pilot locking on top of an unrelated create and keeps both commits',
  { timeout: 20000 },
  async () => {
    const owner = await client()
    const start = generation
    const result = await compete(
      () => owner.call(first, create('Parallel')),
      () => owner.call(second, lock),
      true,
    )
    if (result.status === 'rejected') throw result.reason
    expect(workspace(result.value).pilot).toEqual({ locked: true, revision: 1 })
    const state = await owner.state()
    expect(state.pilot).toEqual({ locked: true, revision: 1 })
    expect(state.items.map((item) => item.source)).toEqual(['Parallel'])
    expect(state.audit.filter((e) => e.action === 'setPilot')).toHaveLength(1)
    expect(generation).toBe(start + 2)
  },
)

it(
  'refuses a second pilot lock using the previous policy revision after a conditional retry',
  { timeout: 20000 },
  async () => {
    const owner = await client()
    const start = generation
    const result = await compete(
      () => owner.call(first, lock),
      () => owner.call(second, lock),
      true,
    )
    expect(result.status).toBe('rejected')
    if (result.status === 'rejected')
      expect(result.reason.message).toBe('STALE_VERSION')
    const state = await owner.state()
    expect(state.pilot).toEqual({ locked: true, revision: 1 })
    expect(state.audit.filter((e) => e.action === 'setPilot')).toHaveLength(1)
    expect(generation).toBe(start + 1)
  },
)

it.each(['correction', 'unrelated'] as const)(
  'checks the original item revision when replaying a withdrawal after another write (%s)',
  { timeout: 20000 },
  async (scenario) => {
    const owner = await client()
    const author = await member(owner)
    const item = workspace(await author.call(first, create('Consent'))).items[0]
    const ref = { id: item.id, version: item.version }
    const verified = workspace(
      await owner.call(first, {
        action: 'verify',
        ...ref,
        revision: item.history.length,
      }),
    ).items[0]
    const confirmed = workspace(
      await author.call(first, {
        action: 'confirm',
        ...ref,
        revision: verified.history.length,
      }),
    ).items[0]
    expect(confirmed.confirmed).toBe(true)
    const revision = confirmed.history.length
    const competing =
      scenario === 'correction'
        ? { action: 'changes', ...ref, revision, note: 'Review again' }
        : create('Different')
    const withdraw = {
      action: 'withdraw',
      ...ref,
      revision,
      requestId: randomUUID(),
    }
    const start = generation
    const result = await compete(
      () => owner.call(first, competing),
      () => author.call(second, withdraw),
      true,
    )
    const state = await owner.state()
    const current = state.items.find((i) => i.id === ref.id)!
    expect(current.confirmed).toBe(false)
    if (scenario === 'correction') {
      expect(result.status).toBe('rejected')
      if (result.status === 'rejected')
        expect(result.reason.message).toBe('STALE_VERSION')
      expect(current.state).toBe('changes')
      expect(current.history.map((e) => e.action)).toEqual([
        'create',
        'verify',
        'confirm',
        'changes',
      ])
      expect(generation).toBe(start + 1)
    } else {
      if (result.status === 'rejected') throw result.reason
      expect(workspace(result.value).items[0].confirmed).toBe(false)
      expect(state.items.map((i) => i.source).sort()).toEqual([
        'Consent',
        'Different',
      ])
      expect(current.state).toBe('verified')
      expect(current.history.map((e) => e.action)).toEqual([
        'create',
        'verify',
        'confirm',
        'withdraw',
      ])
      expect(generation).toBe(start + 2)
    }
  },
)
