import { randomUUID } from 'node:crypto'
import { setTimeout as pause } from 'node:timers/promises'

function stats(times) {
  const sorted = [...times].sort((a, b) => a - b)
  const p = (q) => Number(sorted[Math.ceil(sorted.length * q) - 1].toFixed(2))
  return { n: sorted.length, p50: p(0.5), p90: p(0.9), max: p(1) }
}

async function setup(call, index, writers) {
  const organization = 'Synthetic group ' + index
  async function session(n, invite) {
    const { cookie, body } = await call(
      n % 2,
      {
        ...(invite
          ? { action: 'join', invite }
          : { action: 'register', organization }),
        name: 'Sample ' + n,
        password: randomUUID(),
      },
      '',
    )
    if (!cookie || !body.ok || !body.workspace)
      throw Error('Scenario setup failed')
    const { code, actor, sessionTag } = body.workspace
    if (!code || !actor?.id || !sessionTag) throw Error('Missing session scope')
    function check(w) {
      if (
        !w ||
        w.organization !== organization ||
        w.code !== code ||
        w.actor.id !== actor.id ||
        w.sessionTag !== sessionTag ||
        w.actor.role !== (n ? 'member' : 'owner') ||
        (n &&
          (w.storage ||
            w.members.length ||
            w.inbox ||
            w.audit.length ||
            w.items.some((item) => item.authorId !== actor.id)))
      )
        throw Error('Unexpected workspace scope')
    }
    check(body.workspace)
    async function request(replica, input) {
      const { body } = await call(
        replica,
        { ...input, actorId: actor.id, sessionTag },
        cookie,
      )
      if (!body.ok) throw Error('Request failed')
      check(body.workspace)
      return body
    }
    return { id: actor.id, code, request, records: new Map() }
  }

  const owner = await session(0)
  const members = []
  for (let n = 1; n <= writers; n++) {
    const { invite } = await owner.request(0, {
      action: 'invite',
      role: 'member',
    })
    if (!invite) throw Error('Missing invitation')
    const member = await session(n, invite)
    if (member.code !== owner.code) throw Error('Unexpected workspace scope')
    members.push(member)
  }
  if (new Set([owner, ...members].map((m) => m.id)).size !== writers + 1)
    throw Error('Duplicate member')
  return { owner, members }
}

// Compare identifiers too. A replay must preserve the original record even
// when another process handles the identical request.
function exact(items, members, rounds) {
  const expected = new Map()
  for (const member of members) {
    for (let round = 0; round < rounds; round++) {
      const source = 'Synthetic-' + round
      expected.set(member.id + '/' + source, member.records.get(source))
    }
  }
  const ids = new Set()
  for (const item of items) {
    const key = item.authorId + '/' + item.source
    if (
      !item.id ||
      ids.has(item.id) ||
      expected.get(key) !== item.id ||
      item.state !== 'pending' ||
      item.history.length !== 1 ||
      item.history[0].action !== 'create'
    )
      return false
    ids.add(item.id)
    expected.delete(key)
  }
  return !expected.size && items.length === members.length * rounds
}

export async function runScenario({
  call,
  groups,
  writers,
  rounds,
  begin,
  end,
}) {
  if (![groups, writers, rounds].every((n) => Number.isSafeInteger(n) && n > 0))
    throw Error('Invalid scenario dimensions')
  const teams = []
  for (let i = 0; i < groups; i++) teams.push(await setup(call, i, writers))
  if (new Set(teams.map((t) => t.owner.code)).size !== groups)
    throw Error('Duplicate workspace')

  let clientRetries = 0
  let errors = 0
  const elapsed = { create: [], replay: [], state: [] }
  begin()
  try {
    for (let round = 0; round < rounds; round++) {
      const tasks = teams.flatMap(({ members }) =>
        members.map((member, i) => ({
          member,
          replica: (i + round) % 2,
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
      for (const phase of ['create', 'replay', 'state']) {
        await Promise.all(
          tasks.map(async ({ member, replica, write }) => {
            const start = performance.now()
            const target = phase === 'create' ? replica : 1 - replica
            const input = phase === 'state' ? { action: 'state' } : write
            for (let attempt = 0; ; attempt++) {
              try {
                const { workspace } = await member.request(target, input)
                if (phase === 'create') {
                  const item = workspace.items.find(
                    (r) => r.source === write.source,
                  )
                  member.records.set(write.source, item?.id)
                }
                if (!exact(workspace.items, [member], round + 1)) errors++
                break
              } catch (error) {
                // Only explicit conditional-write rejections can be retried.
                if (
                  error?.message !== 'REJECTED_WRITE' ||
                  phase === 'state' ||
                  attempt >= 3 ||
                  performance.now() - start >= 30000
                ) {
                  errors++
                  break
                }
                clientRetries++
                await pause((25 + Math.random() * 50) * 2 ** attempt)
              }
            }
            elapsed[phase].push(performance.now() - start)
          }),
        )
      }
    }
  } finally {
    end()
  }

  const counts = await Promise.all(
    teams.map(async ({ owner, members }) => {
      try {
        const views = await Promise.all(
          [0, 1].map((replica) => owner.request(replica, { action: 'state' })),
        )
        for (const { workspace } of views) {
          const expected = new Map(members.map((m) => [m.id, 'member']))
          expected.set(owner.id, 'owner')
          for (const { id, role } of workspace.members) {
            if (expected.get(id) !== role || !expected.delete(id))
              throw Error('Unexpected roster')
          }
          if (expected.size || !exact(workspace.items, members, rounds))
            throw Error('Unexpected owner view')
        }
        return views[0].workspace.items.length
      } catch {
        // Never pass through remote errors, session data or item contents.
      }
      errors++
      return 0
    }),
  )
  const records = counts.reduce((sum, count) => sum + count, 0)
  const times = Object.values(elapsed).flat()
  if (
    errors ||
    records !== groups * writers * rounds ||
    times.length !== records * 3
  )
    throw Error('Scenario verification failed')
  return {
    latencyMs: stats(times),
    byActionMs: {
      create: stats(elapsed.create),
      replay: stats(elapsed.replay),
      state: stats(elapsed.state),
    },
    clientRetries,
    errors,
    records,
    verified: true,
  }
}
