// CURNUL_BENCH_REPLICAS=1, vitest run bench/replicas.test.ts --reporter=verbose
// Two module graphs in one process. Real service transactions, no provider or HTTP timings.
import { randomUUID } from 'node:crypto'
import { channel } from 'node:diagnostics_channel'
import { setTimeout as pause } from 'node:timers/promises'
import { expect, it, vi } from 'vitest'
import type { WorkspaceData } from '../shared/session'

const blobs = vi.hoisted(() => {
  class BlobNotFoundError extends Error {}
  class BlobPreconditionFailedError extends Error {}
  const store = new Map<
    string,
    { bytes: Buffer; version: number; failures: number }
  >()
  const read = (key: string) => {
    const row = store.get(key)
    if (!row) throw new BlobNotFoundError()
    return row
  }
  return {
    store,
    BlobNotFoundError,
    BlobPreconditionFailedError,
    async head(key: string) {
      const row = read(key)
      return {
        pathname: key,
        size: row.bytes.length,
        etag: String(row.version),
      }
    },
    async get(key: string, options: { access: string; useCache: boolean }) {
      if (options.access !== 'private' || options.useCache !== false)
        throw Error('read options')
      const bytes = read(key).bytes
      return {
        statusCode: 200,
        blob: { pathname: key, size: bytes.length },
        stream: new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(Buffer.from(bytes))
            controller.close()
          },
        }),
      }
    },
    async put(
      key: string,
      bytes: Buffer,
      options: { access: string; allowOverwrite: boolean; ifMatch?: string },
    ) {
      if (
        options.access !== 'private' ||
        !/^workspaces\/v1\/dev\/[a-f0-9]{20}\.sqlite$/.test(key)
      )
        throw Error('write options')
      // Compare and publish without yielding. Every successful write advances the origin ETag.
      const row = store.get(key)
      if (
        row
          ? !options.allowOverwrite || options.ifMatch !== String(row.version)
          : options.allowOverwrite || options.ifMatch !== undefined
      ) {
        if (row) row.failures++
        throw new BlobPreconditionFailedError()
      }
      store.set(key, {
        bytes: Buffer.from(bytes),
        version: (row?.version ?? 0) + 1,
        failures: row?.failures ?? 0,
      })
    },
  }
})
vi.mock('@vercel/blob', () => blobs)

function knob(name: string, fallback: number, min: number, max: number) {
  const raw = process.env['CURNUL_BENCH_' + name] ?? String(fallback)
  if (!/^\d+$/.test(raw) || Number(raw) < min || Number(raw) > max)
    throw Error(name + ' must be an integer in ' + min + '..' + max)
  return Number(raw)
}
function stats(times: number[]) {
  const sorted = [...times].sort((a, b) => a - b)
  const p = (q: number) =>
    sorted.length
      ? Number(sorted[Math.ceil(sorted.length * q) - 1].toFixed(2))
      : null
  return { n: sorted.length, p50: p(0.5), p90: p(0.9), max: p(1) }
}

async function replica() {
  vi.resetModules()
  const { execute } = await import('../server/service')
  const { withWorkspaceQueue } = await import('../server/queue')
  const { RejectedWrite } = await import('../server/storage')
  return { execute, withWorkspaceQueue, RejectedWrite }
}
type Execute = Awaited<ReturnType<typeof replica>>['execute']

async function setup(index: number, writers: number, replicas: Execute[]) {
  const org = 'Synthetic group ' + index
  async function session(n: number, invite?: string) {
    const result = await replicas[n % 2]({
      action: invite ? 'join' : 'register',
      organization: org,
      name: 'Sample ' + n,
      password: randomUUID(),
      invite,
    })
    if (!result.cookie || !result.body.ok || !result.body.workspace)
      throw Error('setup')
    const { code, actor, sessionTag } = result.body.workspace
    const call = async (execute: Execute, payload: Record<string, unknown>) => {
      const { body } = await execute(
        { ...payload, actorId: actor.id, sessionTag },
        result.cookie,
      )
      if (!body.ok)
        throw Error(body.error === 'CONFLICT' ? 'CONFLICT' : 'rejected')
      const w = body.workspace
      if (
        !w ||
        w.code !== code ||
        w.organization !== org ||
        w.actor.id !== actor.id ||
        w.actor.role !== (n ? 'member' : 'owner') ||
        w.sessionTag !== sessionTag ||
        (n &&
          (w.storage ||
            w.members.length ||
            w.inbox ||
            w.items.some((item) => item.authorId !== actor.id)))
      )
        throw Error('scope')
      return { w, invite: body.invite }
    }
    return { id: actor.id, code, call }
  }
  const owner = await session(0)
  const members = []
  for (let n = 1; n <= writers; n++) {
    const { invite } = await owner.call(replicas[0], {
      action: 'invite',
      role: 'member',
    })
    if (!invite) throw Error('invite')
    const member = await session(n, invite)
    if (member.code !== owner.code) throw Error('scope')
    members.push(member)
  }
  return { owner, members, errors: 0, conflicts: 0, retries: 0 }
}

function exact(w: WorkspaceData, authors: string[], rounds: number) {
  const expected = new Set(
    authors.flatMap((id) =>
      Array.from({ length: rounds }, (_, r) => id + '/Synthetic-' + r),
    ),
  )
  return (
    w.items.length === authors.length * rounds &&
    new Set(w.items.map((item) => item.id)).size === w.items.length &&
    w.items.every(
      (item) =>
        item.state === 'pending' &&
        item.history.length === 1 &&
        item.history[0].action === 'create' &&
        expected.delete(item.authorId + '/' + item.source),
    ) &&
    !expected.size
  )
}

async function measure(groups: number, writers: number, rounds: number) {
  const a = await replica(),
    b = await replica()
  expect(a.withWorkspaceQueue === b.withWorkspaceQueue).toBe(false)
  const replicas = [a.execute, b.execute]
  const teams = []
  // Exclude account setup, password hashing and final audits.
  for (let i = 0; i < groups; i++) teams.push(await setup(i, writers, replicas))
  const waits: number[] = [],
    depths: number[] = []
  const elapsed = {
    create: [] as number[],
    replay: [] as number[],
    state: [] as number[],
  }
  let internalRetries = 0
  const metric = channel('curnul.storage')
  const observe = (msg: unknown) => {
    const event = msg as { type: string; depth: number; waitMs: number }
    if (event.type === 'queue') {
      waits.push(event.waitMs)
      depths.push(event.depth)
    }
    if (event.type === 'retry') internalRetries++
  }
  const retryLimit = 3
  metric.subscribe(observe)
  const start = performance.now()
  try {
    for (let round = 0; round < rounds; round++) {
      const tasks = teams.flatMap((team) =>
        team.members.map((member, i) => ({
          team,
          member,
          i,
          write: {
            action: 'create',
            requestId: randomUUID(),
            role: 'test',
            title: 'Sample ' + i,
            source: 'Synthetic-' + round,
            evidence: 'Synthetic work evidence',
          },
        })),
      )
      // The second replica must recognize the first replica's request ID.
      for (const phase of ['create', 'replay', 'state'] as const) {
        await Promise.all(
          tasks.map(async ({ team, member, i, write }) => {
            const begin = performance.now()
            const execute =
              replicas[(i + round + Number(phase !== 'create')) % 2]
            const payload = phase === 'state' ? { action: 'state' } : write
            for (let attempt = 0; ; attempt++) {
              try {
                const { w } = await member.call(execute, payload)
                if (!exact(w, [member.id], round + 1)) team.errors++
                break
              } catch (error) {
                const conflict =
                  error instanceof Error && error.message === 'CONFLICT'
                if (conflict) team.conflicts++
                const rejected =
                  error instanceof a.RejectedWrite ||
                  error instanceof b.RejectedWrite
                if (
                  !rejected ||
                  phase === 'state' ||
                  attempt === retryLimit ||
                  performance.now() - begin >= 30000
                ) {
                  team.errors++
                  break
                }
                team.retries++
                await pause((25 + Math.random() * 50) * 2 ** attempt)
              }
            }
            elapsed[phase].push(performance.now() - begin)
          }),
        )
      }
    }
  } finally {
    metric.unsubscribe(observe)
  }
  const wallMs = performance.now() - start
  const outcomes = await Promise.all(
    teams.map(async (team, index) => {
      const row = blobs.store.get(
        'workspaces/v1/dev/' + team.owner.code + '.sqlite',
      )
      let verified = false,
        records = 0
      try {
        const { w } = await team.owner.call(replicas[index % 2], {
          action: 'state',
        })
        records = w.items.length
        verified = exact(
          w,
          team.members.map((m) => m.id),
          rounds,
        )
      } catch {
        team.errors++
      }
      return {
        group: index + 1,
        records,
        verified,
        errors: team.errors,
        conflicts: team.conflicts,
        clientRetries: team.retries,
        casFailures: row?.failures ?? 0,
        bytes: row?.bytes.length ?? 0,
      }
    }),
  )
  const times = Object.values(elapsed).flat()
  const sum = (key: 'errors' | 'clientRetries' | 'conflicts' | 'casFailures') =>
    outcomes.reduce((s, o) => s + o[key], 0)
  console.log(
    JSON.stringify({
      benchmark: 'synthetic-replica-cas',
      groups,
      writers,
      rounds,
      replicas: 2,
      retryLimit,
      wallMs: Math.round(wallMs),
      logicalOpsPerSec: Math.round((1000 * times.length) / wallMs),
      latencyMs: stats(times),
      byActionMs: {
        create: stats(elapsed.create),
        replay: stats(elapsed.replay),
        state: stats(elapsed.state),
      },
      waitMs: stats(waits),
      maxAhead: Math.max(0, ...depths),
      internalRetries,
      casFailures: sum('casFailures'),
      conflicts: sum('conflicts'),
      clientRetries: sum('clientRetries'),
      errors: sum('errors'),
      outcomes,
    }),
  )
  expect(blobs.store.size).toBe(groups)
  expect(times.length).toBe(groups * writers * rounds * 3)
  expect(sum('casFailures')).toBeGreaterThan(0)
  expect(sum('errors')).toBe(0)
  expect(outcomes.every((o) => o.verified && o.bytes > 0)).toBe(true)
}

it.runIf(process.env.CURNUL_BENCH_REPLICAS === '1')(
  'measures two replica queues sharing synthetic SQLite snapshots',
  async () => {
    vi.stubEnv('VERCEL', '1')
    vi.stubEnv('VERCEL_ENV', 'preview')
    vi.stubEnv('BLOB_READ_WRITE_TOKEN', 'fake-local-only')
    vi.stubGlobal('fetch', async () => {
      throw Error('network disabled')
    })
    try {
      await measure(
        knob('GROUPS', 1, 1, 10),
        knob('WRITERS', 4, 2, 20),
        knob('ROUNDS', 1, 1, 10),
      )
    } finally {
      blobs.store.clear()
      vi.unstubAllGlobals()
      vi.unstubAllEnvs()
      vi.resetModules()
    }
  },
  600000,
)
