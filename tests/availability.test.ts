import { memberGuard } from './memberGuard'
import { DatabaseSync } from 'node:sqlite'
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
    manual: (revision: number) =>
      call('setAvailability', { revision, manual: true }),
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
  await owner.call('remove', memberGuard(await owner.state(), reviewer.id))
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

it('K06 lets only the declarer switch to manual scheduling and erases prior starts', async () => {
  const { owner, reviewer, add } = await team()
  const member = await add('Member', 'member')
  await expect(member.manual(0)).rejects.toThrow('INVALID_STATE')
  await member.set(0, [start])
  await expect(owner.manual(1)).rejects.toThrow('FORBIDDEN')
  for (const fields of [
    { starts: [] },
    { starts: [start] },
    { manual: false, starts: [] },
    { manual: 'true' },
    { uid: reviewer.id },
    { reason: 'Private sample' },
  ]) {
    await expect(
      member.call('setAvailability', {
        revision: 1,
        manual: true,
        ...fields,
      }),
    ).rejects.toThrow('INVALID_INPUT')
  }
  expect((await owner.state()).availability?.[0].starts).toEqual([start])
  vi.mocked(Date.now).mockReturnValue(now + 1)
  const manual = {
    uid: member.id,
    revision: 2,
    starts: [],
    checkedAt: now + 1,
    manual: true,
  }
  expect((await member.manual(1)).availability).toEqual([manual])
  await expect(member.manual(1)).rejects.toThrow('STALE_VERSION')
  await expect(member.manual(2)).rejects.toThrow('INVALID_STATE')
  await expect(member.set(1, [start])).rejects.toThrow('STALE_VERSION')
  const current = await owner.state()
  expect(current.availability).toEqual([manual])
  expect(JSON.stringify(current)).not.toContain(String(start))
  expect(
    JSON.parse(
      current.audit.find((row) => row.action === 'setAvailability')!.target,
    ),
  ).toEqual({ revision: 2, manual: true })
  const peer = await reviewer.state()
  expect(peer.availability ?? []).toEqual([])
  expect(JSON.stringify(peer)).not.toContain('"manual":true')
  expect((await member.set(2, [])).availability).toEqual([
    { uid: member.id, revision: 3, checkedAt: now + 1, starts: [] },
  ])
})

it('K05 binds manual bookings to the current opt-out through pauses, renewals and exact retries', async () => {
  const { owner, reviewer, entry } = await team()
  const item = await entry('manual-switch')
  await owner.call('assignReviewer', item)
  const request = { ...item, revision: 2 }
  const confirmed = { ...request, manualRevision: 2 }
  await expect(owner.call('reserve', confirmed)).rejects.toThrow('CONFLICT')
  await reviewer.set(0, [])
  await reviewer.manual(1)
  for (const fields of [{}, { manualRevision: 1 }, { manualRevision: 3 }])
    await expect(
      owner.call('reserve', { ...request, ...fields }),
    ).rejects.toThrow('CONFLICT')
  const { slots } = await owner.call('reserve', confirmed)
  expect(slots).toHaveLength(1)
  await reviewer.set(2, [])
  expect((await owner.call('reserve', confirmed)).slots).toEqual(slots)
  await owner.call('release', { ...request, booking: slots[0].booking })
  await expect(owner.call('reserve', request)).rejects.toThrow('CONFLICT')
  await reviewer.set(3, [start])
  await expect(owner.call('reserve', confirmed)).rejects.toThrow('CONFLICT')
  await expect(
    owner.call('reserve', { ...request, manualRevision: 4 }),
  ).rejects.toThrow('CONFLICT')
  await reviewer.manual(4)
  await expect(owner.call('reserve', confirmed)).rejects.toThrow('CONFLICT')
  expect(
    (await owner.call('reserve', { ...request, manualRevision: 5 })).slots,
  ).toHaveLength(1)
})

it('K05 validates manual confirmation per plan entry and rolls back a stale second entry', async () => {
  const { owner, reviewer, add, entry } = await team()
  const other = await add('Second', 'reviewer')
  await reviewer.set(0, [start])
  await reviewer.manual(1)
  await other.set(0, [])
  await other.set(1, [start])
  await other.manual(2)
  const first = { ...(await entry('first')), manualRevision: 2 }
  const second = await entry('second', other.id)
  const plan = (fields: object) =>
    owner.call('planReviews', {
      entries: [first, { ...second, ...fields }],
    })
  const before = await owner.state()
  await expect(plan({})).rejects.toThrow('CONFLICT')
  await expect(plan({ manualRevision: 2 })).rejects.toThrow('CONFLICT')
  await other.set(3, [start])
  await expect(plan({ manualRevision: 3 })).rejects.toThrow('CONFLICT')
  const failed = await owner.state()
  expect(failed.slots).toEqual([])
  expect(failed.items).toEqual(before.items)
  await other.manual(4)
  expect((await plan({ manualRevision: 5 })).slots).toHaveLength(2)
})

it('reads pre-migration schedules without writing and upgrades only on mutation', async () => {
  const { owner, reviewer, add } = await team()
  const member = await add('Member', 'member')
  const path = join(dir, (await owner.state()).code + '.sqlite')
  const db = new DatabaseSync(path)
  try {
    db.exec(`CREATE TABLE review_availability (
      uid TEXT PRIMARY KEY, revision INTEGER NOT NULL,
      checked_at INTEGER NOT NULL, starts TEXT NOT NULL
    ) STRICT`)
    const insert = db.prepare('INSERT INTO review_availability VALUES(?,?,?,?)')
    insert.run(reviewer.id, 7, now, JSON.stringify([start]))
    insert.run(member.id, 2, now, '[]')
    const columns = () =>
      db
        .prepare('PRAGMA table_info(review_availability)')
        .all()
        .map((row) => row.name)
    const legacy = { uid: member.id, revision: 2, checkedAt: now, starts: [] }
    expect((await member.state()).availability).toEqual([legacy])
    expect((await reviewer.state()).availability).toEqual([
      { uid: reviewer.id, revision: 7, checkedAt: now, starts: [start] },
    ])
    expect(columns()).not.toContain('manual')
    await reviewer.manual(7)
    expect(columns()).toContain('manual')
    expect((await member.state()).availability).toEqual([legacy])
    expect(
      db
        .prepare(
          'SELECT manual,starts,revision FROM review_availability WHERE uid=?',
        )
        .get(reviewer.id),
    ).toEqual({ manual: 1, starts: '[]', revision: 8 })
    expect(
      db
        .prepare('SELECT manual FROM review_availability WHERE uid=?')
        .get(member.id),
    ).toEqual({ manual: 0 })
  } finally {
    db.close()
  }
})

it.each(['declared', 'manual'])(
  'pauses %s availability on downgrade and requires fresh consent after promotion',
  async (mode) => {
    const { owner, reviewer, add, entry } = await team()
    const peer = await add('Peer', 'member')
    const peerSchedule = await peer.set(0, [start + step])
    await reviewer.set(0, [start])
    const manual = mode === 'manual'
    if (manual) await reviewer.manual(1)
    const revision = manual ? 2 : 1
    const id = reviewer.id
    const downgraded = await owner.call('setRole', {
      ...memberGuard(await owner.state(), id),
      role: 'viewer',
    })
    expect(downgraded.availability).toEqual(peerSchedule.availability)
    const paused = { uid: id, revision: revision + 1, checkedAt: 0, starts: [] }
    const db = new DatabaseSync(join(dir, downgraded.code + '.sqlite'), {
      readOnly: true,
    })
    try {
      expect(
        db.prepare('SELECT * FROM review_availability WHERE uid=?').get(id),
      ).toEqual({
        uid: id,
        revision: paused.revision,
        checked_at: 0,
        starts: '[]',
        manual: 0,
      })
    } finally {
      db.close()
    }
    await expect(reviewer.set(revision, [start])).rejects.toThrow(
      'UNAUTHORIZED',
    )
    const promoted = await owner.call('setRole', {
      ...memberGuard(await owner.state(), id),
      role: 'reviewer',
    })
    expect(promoted.availability).toContainEqual(paused)
    const returned = await reviewer.login()
    expect((await returned.state()).availability).toEqual([paused])
    const request = await entry('Requires reconfirmation')
    for (const choice of [{}, { manualRevision: revision }])
      await expect(
        owner.call('planReviews', { entries: [{ ...request, ...choice }] }),
      ).rejects.toThrow('CONFLICT')
    await expect(returned.set(revision, [start])).rejects.toThrow(
      'STALE_VERSION',
    )
    await returned.set(paused.revision, [start])
    const booked = await owner.call('planReviews', { entries: [request] })
    expect(booked.slots).toHaveLength(1)
    expect((await peer.state()).availability).toEqual(peerSchedule.availability)
  },
  15000,
)

it('does not enroll a never-declared reviewer during a viewer round trip', async () => {
  const { owner, reviewer, add, entry } = await team()
  const peer = await add('Peer', 'member')
  await peer.set(0, [start])
  const id = reviewer.id
  await owner.call('setRole', {
    ...memberGuard(await owner.state(), id),
    role: 'viewer',
  })
  await owner.call('setRole', {
    ...memberGuard(await owner.state(), id),
    role: 'reviewer',
  })
  expect((await (await reviewer.login()).state()).availability ?? []).toEqual(
    [],
  )
  const request = await entry('Still manual by default')
  expect(
    (await owner.call('planReviews', { entries: [request] })).slots,
  ).toHaveLength(1)
}, 15000)
