// Explicit opt-in, real service sessions, temporary SQLite only. No HTTP or external providers.
import { channel } from 'node:diagnostics_channel'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { it, expect } from 'vitest'
import { execute } from '../server/service'

const people = 20,
  cycles = 10
function stats(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b)
  const at = (q: number) =>
    Number(sorted[Math.ceil(sorted.length * q) - 1].toFixed(2))
  return { n: sorted.length, p50: at(0.5), p90: at(0.9), max: at(1) }
}
async function measure(groups: number, dir: string) {
  const team = async (index: number) => {
    const org = 'Synthetic team ' + index
    async function start(n: number, invite?: string) {
      const r = await execute(
        {
          action: invite ? 'join' : 'register',
          organization: org,
          name: 'Sample ' + n,
          password: randomUUID(),
          invite,
        },
        '',
        dir,
      )
      if (!r.body.ok || !r.body.workspace || !r.cookie)
        throw Error('setup failed')
      const { actor, sessionTag, code } = r.body.workspace
      const call = async (action: string, payload: object = {}) => {
        const result = await execute(
          { action, actorId: actor.id, sessionTag, ...payload },
          r.cookie,
          dir,
        )
        if (!result.body.ok || !result.body.workspace)
          throw Error('missing response')
        const w = result.body.workspace
        if (
          w.code !== code ||
          w.organization !== org ||
          w.actor.id !== actor.id ||
          (n !== 0 &&
            (w.inbox ||
              w.members.length ||
              w.items.some((item) => item.authorId !== actor.id)))
        )
          throw Error('scope mismatch')
        return result.body
      }
      return { call, code, n }
    }
    const owner = await start(0)
    const users = [owner]
    for (let n = 1; n < people; n++) {
      const { invite } = await owner.call('invite', { role: 'member' })
      if (!invite) throw Error('invite')
      users.push(await start(n, invite))
    }
    return users
  }
  const teams = []
  // Exclude intentional password hashing cost from the timed workload.
  for (let i = 0; i < groups; i++) teams.push(await team(i))
  const users = teams.flat()
  const latencies: Record<string, number[]> = {},
    waits: number[] = [],
    depths: number[] = []
  let retries = 0
  const metric = channel('curnul.storage')
  const observe = (message: unknown) => {
    const data = message as { type: string; waitMs: number; depth: number }
    if (data.type === 'queue') {
      waits.push(data.waitMs)
      depths.push(data.depth)
    }
    if (data.type === 'retry') retries++
  }
  metric.subscribe(observe)
  const begin = performance.now()
  const failures: string[] = []
  try {
    for (let round = 0; round < cycles; round++) {
      const payloads = users.map(({ n }) => ({
        requestId: randomUUID(),
        title: 'Sample ' + n,
        role: 'test',
        source: 'Synthetic-' + round,
        evidence: 'Synthetic work evidence',
      }))
      for (const phase of ['create', 'replay', 'profile', 'state', 'sync']) {
        await Promise.all(
          users.map(async ({ call, n }, i) => {
            const start = performance.now()
            const action =
              phase === 'replay'
                ? 'create'
                : phase === 'sync' && n !== 0
                  ? 'state'
                  : phase
            try {
              const r = await call(
                action,
                action === 'create'
                  ? payloads[i]
                  : action === 'sync'
                    ? { source: round % 2 ? 'sop' : 'ticket' }
                    : {},
              )
              const w = r.workspace!
              if (n !== 0 && w.items.length !== round + 1)
                throw Error('unexpected count')
              if (action === 'sync' && !w.inbox?.pending.length)
                throw Error('missing sync')
            } catch (error) {
              failures.push(error instanceof Error ? error.message : 'unknown')
            }
            ;(latencies[action === 'state' ? 'state' : phase] ??= []).push(
              performance.now() - start,
            )
          }),
        )
      }
    }
  } finally {
    metric.unsubscribe(observe)
  }
  const elapsed = performance.now() - begin
  const times = Object.values(latencies).flat()
  const sizes = await Promise.all(
    teams.map(
      async ([owner]) => (await stat(join(dir, owner.code + '.sqlite'))).size,
    ),
  )
  console.log(
    'Synthetic SQLite ' +
      JSON.stringify({
        groups,
        people,
        cycles,
        wallMs: Math.round(elapsed),
        requestsPerSec: Math.round((times.length * 1000) / elapsed),
        latencyMs: stats(times),
        byActionMs: Object.fromEntries(
          Object.entries(latencies).map(([k, v]) => [k, stats(v)]),
        ),
        waitMs: stats(waits),
        maxAhead: Math.max(...depths),
        retries,
        errors: failures.length,
        maxBytes: Math.max(...sizes),
      }),
  )
  expect(failures.length).toBe(0)
  expect(times.length).toBe(groups * people * cycles * 5)
  expect(waits.length).toBe(times.length)
  for (const [owner] of teams) {
    const w = (await owner.call('state')).workspace!
    expect(w.items).toHaveLength(people * cycles)
    expect(new Set(w.items.map((i) => i.authorId)).size).toBe(people)
    expect(
      w.items.every((i) => i.history.length === 1 && i.state === 'pending'),
    ).toBe(true)
    expect(new Set(w.items.map((i) => i.authorId + '/' + i.source)).size).toBe(
      people * cycles,
    )
  }
}
it('measures one team then ten simultaneous teams without lost or duplicated items', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'curnul-scale-'))
  try {
    for (const groups of [1, 10]) await measure(groups, dir)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}, 600000)
