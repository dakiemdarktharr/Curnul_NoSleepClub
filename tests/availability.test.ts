import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { execute } from '../server/service'

const now = Date.UTC(2027, 0, 1, 8)
const day = 86_400_000
const step = 1_800_000
const start = now + 2 * day + step
let dir: string

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'curnul-availability-'))
  vi.spyOn(Date, 'now').mockReturnValue(now)
})
afterEach(async () => {
  vi.restoreAllMocks()
  await rm(dir, { recursive: true, force: true })
})

async function account(name: string, fields: object, password = randomUUID()) {
  const { body, cookie } = await execute({ ...fields, name, password }, '', dir)
  if (!body.ok || !body.workspace || !cookie)
    throw Error('Authentication failed')
  const { actor, sessionTag, code } = body.workspace
  const call = async (action: string, data: object = {}) => {
    const result = await execute(
      { action, ...data, actorId: actor.id, sessionTag },
      cookie,
      dir,
    )
    if (!result.body.ok) throw Error(result.body.error)
    if (!result.body.workspace) throw Error('Missing workspace')
    return { ...result.body.workspace, invite: result.body.invite }
  }
  return {
    id: actor.id,
    call,
    state: () => call('state'),
    set: (revision: number, starts: number[]) =>
      call('setAvailability', { revision, starts }),
    login: (): ReturnType<typeof account> =>
      account(name, { action: 'login', code }, password),
  }
}

async function team() {
  const owner = await account('Owner', {
    action: 'register',
    organization: 'Sample',
  })
  const add = async (name: string, role: string) => {
    const { invite } = await owner.call('invite', { role })
    return account(name, { action: 'join', invite })
  }
  const reviewer = await add('Reviewer', 'reviewer')
  const entry = async (source: string, uid = reviewer.id) => {
    const { items } = await owner.call('create', {
      title: 'Sample',
      source,
      evidence: 'Synthetic',
      role: 'write',
    })
    const item = items.find((i) => i.source === source)!
    return {
      id: item.id,
      version: item.version,
      revision: 1,
      reviewer: uid,
      start,
    }
  }
  return { owner, reviewer, add, entry }
}

it('K06 restricts declarations to the signed-in account and hides other schedules across responses', async () => {
  const { owner, reviewer, add } = await team()
  const member = await add('Member', 'member')
  const viewer = await add('Viewer', 'viewer')
  for (const actor of [viewer, owner])
    await expect(actor.set(0, [start])).rejects.toThrow('FORBIDDEN')

  const first = {
    uid: reviewer.id,
    checkedAt: now,
    revision: 1,
    starts: [start],
  }
  const second = {
    uid: member.id,
    checkedAt: now,
    revision: 1,
    starts: [start + step],
  }
  expect((await reviewer.set(0, first.starts)).availability).toEqual([first])
  const saved = await member.set(0, second.starts)
  expect(saved.availability).toEqual([second])
  expect(JSON.stringify(saved)).not.toContain(String(start))
  expect(JSON.stringify(await reviewer.state())).not.toContain(
    String(start + step),
  )
  const visible = await viewer.state()
  expect(visible.availability ?? []).toEqual([])
  for (const slot of [start, start + step])
    expect(JSON.stringify(visible)).not.toContain(String(slot))
  const all = await owner.state()
  expect(all.availability).toHaveLength(2)
  expect(all.availability).toEqual(expect.arrayContaining([first, second]))
  expect(JSON.stringify(all.audit)).not.toContain(String(start))
  await owner.call('remove', { id: reviewer.id })
  expect((await owner.state()).availability).toEqual([second])
  await expect(reviewer.set(1, [])).rejects.toThrow('UNAUTHORIZED')
})

it('rejects extra fields, malformed values and invalid windows before any declaration is saved', async () => {
  const { owner, reviewer } = await team()
  const last = now + 14 * day
  const full = Array.from({ length: 48 }, (_, i) => last - (47 - i) * step)
  for (const fields of [
    { uid: owner.id },
    { reason: 'Private sample' },
    { checkedAt: now },
    ...[undefined, -1, 0.5, '0'].map((revision) => ({ revision })),
    ...[
      undefined,
      null,
      {},
      [String(start)],
      [start, start],
      [start + 1],
      [now],
      [now - step],
      [last + step],
      [start, ...full],
    ].map((starts) => ({ starts })),
  ]) {
    await expect(
      reviewer.call('setAvailability', {
        revision: 0,
        starts: [start],
        ...fields,
      }),
    ).rejects.toThrow('INVALID_INPUT')
  }
  const before = await owner.state()
  expect(before.availability ?? []).toEqual([])
  expect(JSON.stringify(before)).not.toContain('Private sample')
  expect((await reviewer.set(0, full)).availability).toEqual([
    { uid: reviewer.id, checkedAt: now, revision: 1, starts: full },
  ])
  await expect(reviewer.set(0, [])).rejects.toThrow('STALE_VERSION')
  expect((await owner.state()).availability?.[0].starts).toEqual(full)
})

it('K05 permits manual booking before opt-in and release after withdrawal, but refuses new bookings', async () => {
  const { owner, reviewer, entry } = await team()
  const item = await entry('manual')
  await owner.call('assignReviewer', item)
  const request = { ...item, revision: 2 }
  const { slots } = await owner.call('reserve', request)
  expect(slots).toHaveLength(1)
  const cleared = await reviewer.set(0, [])
  expect(cleared.assignedSlots).toEqual([{ item: item.id, start }])
  expect((await owner.state()).slots).toEqual(slots)
  expect((await owner.call('reserve', request)).slots).toEqual(slots)
  await owner.call('release', { ...request, booking: slots[0].booking })
  await expect(owner.call('reserve', request)).rejects.toThrow('CONFLICT')
  await reviewer.set(1, [start + step])
  await expect(owner.call('reserve', request)).rejects.toThrow('CONFLICT')
  expect(
    (await owner.call('reserve', { ...request, start: start + step })).slots,
  ).toHaveLength(1)
})

it('K01 checks freshness at booking, permits release at expiry and requires a new confirmation', async () => {
  const { owner, reviewer, entry } = await team()
  const planned = await entry('planned')
  const item = await entry('freshness')
  await owner.call('assignReviewer', item)
  const request = { ...item, revision: 2 }
  await reviewer.set(0, [now + step, now + day, start])
  vi.mocked(Date.now).mockReturnValue(now + day - 1)
  // Sessions last 12 hours. Reauthenticate without refreshing the declaration.
  const current = await owner.login()
  expect((await current.state()).availability?.[0].starts).toEqual([
    now + day,
    start,
  ])
  const { slots } = await current.call('reserve', request)
  vi.mocked(Date.now).mockReturnValue(now + day)
  const expired = await current.state()
  expect(expired.slots).toEqual(slots)
  expect(expired.availability).toEqual([
    { uid: reviewer.id, revision: 1, checkedAt: now, starts: [] },
  ])
  await current.call('release', { ...request, booking: slots[0].booking })
  await expect(current.call('reserve', request)).rejects.toThrow('CONFLICT')
  await expect(
    current.call('planReviews', { entries: [planned] }),
  ).rejects.toThrow('CONFLICT')
  const contributor = await reviewer.login()
  expect((await contributor.state()).availability?.[0].starts).toEqual([start])
  const renewed = await contributor.set(1, [start])
  expect(renewed.availability).toEqual([
    { uid: reviewer.id, checkedAt: now + day, starts: [start], revision: 2 },
  ])
  expect((await current.call('reserve', request)).slots).toHaveLength(1)
})

it('K05 rolls back the entire plan when the second reviewer changes availability after preview', async () => {
  const { owner, reviewer, add, entry } = await team()
  const other = await add('Second', 'reviewer')
  await reviewer.set(0, [start])
  await other.set(0, [start])
  const entries = [await entry('first'), await entry('second', other.id)]
  const before = await owner.state()
  await other.set(1, [])
  await expect(other.set(1, [start])).rejects.toThrow('STALE_VERSION')
  await expect(owner.call('planReviews', { entries })).rejects.toThrow(
    'CONFLICT',
  )
  const failed = await owner.state()
  expect(failed.items).toEqual(before.items)
  expect(failed.slots).toEqual([])
  expect(
    failed.audit.some((row) =>
      ['assignReviewer', 'reserve'].includes(row.action),
    ),
  ).toBe(false)
  expect(failed.availability).toContainEqual({
    uid: other.id,
    revision: 2,
    checkedAt: now,
    starts: [],
  })
  await other.set(2, [start])
  expect((await owner.call('planReviews', { entries })).slots).toHaveLength(2)
})
