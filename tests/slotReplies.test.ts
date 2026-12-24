import { memberGuard } from './memberGuard'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { execute } from '../server/service'

const now = Date.UTC(2027, 0, 1, 8)
const step = 1_800_000
const start = now + step
const sample = { title: 'Sample', evidence: 'Synthetic', role: 'write' }
let dir: string

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'curnul-replies-'))
  vi.spyOn(Date, 'now').mockReturnValue(now)
})
afterEach(async () => {
  vi.restoreAllMocks()
  await rm(dir, { recursive: true, force: true })
})

async function account(name: string, fields: object) {
  const password = randomUUID()
  const { body, cookie } = await execute({ name, password, ...fields }, '', dir)
  if (!body.ok || !body.workspace || !cookie)
    throw Error('Authentication failed')
  const { actor, sessionTag, code } = body.workspace
  const call = async (action: string, data: object = {}) => {
    const result = await execute(
      { action, actorId: actor.id, sessionTag, ...data },
      cookie,
      dir,
    )
    if (!result.body.ok) throw Error(result.body.error)
    if (!result.body.workspace) throw Error('Missing workspace')
    return { ...result.body.workspace, invite: result.body.invite }
  }
  const login = (): Promise<{
    state: () => ReturnType<typeof call>
    call: typeof call
  }> => account(name, { action: 'login', code, password })
  return { id: actor.id, call, state: () => call('state'), login }
}

async function team(role = 'reviewer') {
  const owner = await account('Owner', {
    action: 'register',
    organization: 'Sample',
  })
  const add = async (name: string, role: string) => {
    const { invite } = await owner.call('invite', { role })
    return account(name, { action: 'join', invite })
  }
  const reviewer = await add('Reviewer', role)
  async function book(
    source: string,
    author = owner,
    projectId = '',
    at = start,
  ) {
    const { items } = await author.call('create', {
      ...sample,
      source,
      projectId,
    })
    const { id, version } = items.find((i) => i.source === source)!
    if (projectId)
      await owner.call('setAmount', { id, version, revision: 1, amount: 100 })
    const entry = {
      id,
      version,
      revision: projectId ? 2 : 1,
      reviewer: reviewer.id,
      start: at,
    }
    const booked = await owner.call('planReviews', { entries: [entry] })
    const { booking } = booked.slots.find((s) => s.item === id)!
    const request = { ...entry, revision: entry.revision + 1 }
    const accept = { id, booking, response: 'accepted', expected: 'pending' }
    const decline = { ...accept, response: 'declined' }
    const pending = { item: id, booking, start: at, status: 'pending' }
    return { request, accept, decline, pending, booked }
  }
  return { owner, add, reviewer, book }
}

it('limits booking replies to the current assignee and rejects extra data without leaking it', async () => {
  const { owner, reviewer, add, book } = await team()
  const author = await add('Author', 'member')
  const peer = await add('Peer', 'reviewer')
  const { accept, pending, booked } = await book('scope', author)
  expect(booked.slotReplies).toEqual([pending])
  expect(booked.assignedSlots).toEqual([])
  const assigned = await reviewer.state()
  expect(assigned.slotReplies).toEqual([pending])
  expect(assigned.slots).toEqual([])
  expect(assigned.assignedSlots).toEqual([{ item: accept.id, start }])
  for (const actor of [author, peer, owner])
    await expect(actor.call('replySlot', accept)).rejects.toThrow('FORBIDDEN')
  for (const fields of [{ id: randomUUID() }, { booking: randomUUID() }])
    await expect(
      peer.call('replySlot', { ...accept, ...fields }),
    ).rejects.toThrow('FORBIDDEN')
  await expect(
    peer.call('replySlot', { ...accept, actorId: reviewer.id }),
  ).rejects.toThrow('UNAUTHORIZED')
  for (const fields of [
    { reason: 'Private sample' },
    { reviewer: reviewer.id },
    { start },
    { response: 'pending' },
    { expected: 'declined' },
    { expected: undefined },
    { booking: '' },
    { id: null },
  ])
    await expect(
      reviewer.call('replySlot', { ...accept, ...fields }),
    ).rejects.toThrow('INVALID_INPUT')
  const accepted = { ...pending, status: 'accepted' }
  expect((await reviewer.call('replySlot', accept)).slotReplies).toEqual([
    accepted,
  ])
  const state = await owner.state()
  expect(state.slotReplies).toEqual([accepted])
  expect(state.items).toEqual(booked.items)
  expect(state.slots).toEqual(booked.slots)
  expect(JSON.stringify(state)).not.toContain('Private sample')
  const logs = state.audit.filter((row) => row.action === 'replySlot')
  expect(logs).toHaveLength(1)
  expect(JSON.parse(logs[0].target)).toEqual({
    id: accept.id,
    response: 'accepted',
  })
  for (const actor of [peer, author]) {
    const visible = await actor.state()
    expect(visible.slotReplies ?? []).toEqual([])
    expect(JSON.stringify(visible)).not.toContain(accept.booking)
  }
})

it('preserves acceptance on retry and prevents stale replies after release and identical rebooking', async () => {
  const { owner, reviewer, book } = await team()
  const { request, accept, decline, pending } = await book('replacement')
  await reviewer.call('replySlot', accept)
  await expect(reviewer.call('replySlot', decline)).rejects.toThrow(
    'STALE_VERSION',
  )
  await expect(
    reviewer.call('replySlot', { ...accept, expected: 'accepted' }),
  ).rejects.toThrow('INVALID_STATE')
  const retried = await owner.call('reserve', request)
  expect(retried.slotReplies).toEqual([{ ...pending, status: 'accepted' }])
  const released = await owner.call('release', {
    ...request,
    booking: accept.booking,
  })
  expect(released.slotReplies ?? []).toEqual([])
  const replacement = await owner.call('reserve', request)
  const booking = replacement.slots[0].booking
  expect(booking).not.toBe(accept.booking)
  expect(replacement.slotReplies).toEqual([{ ...pending, booking }])
  for (const stale of [accept, decline])
    await expect(reviewer.call('replySlot', stale)).rejects.toThrow(
      'STALE_VERSION',
    )
  expect((await owner.state()).slots).toEqual(replacement.slots)
})

it('withdraws an accepted slot without changing assignment and never restores a replaced decline', async () => {
  const { owner, reviewer, book } = await team()
  const { request, accept, decline, pending, booked } = await book('withdrawal')
  await reviewer.call('replySlot', accept)
  const withdrawn = await reviewer.call('replySlot', {
    ...decline,
    expected: 'accepted',
  })
  const declined = { ...pending, status: 'declined' }
  expect(withdrawn.assignedSlots).toEqual([])
  expect(withdrawn.slotNotices ?? []).toEqual([])
  expect(withdrawn.slotReplies).toEqual([declined])
  const state = await owner.state()
  expect(state.items).toEqual(booked.items)
  expect(state.slots).toEqual([])
  expect(state.slotReplies).toEqual([declined])
  await expect(owner.call('reserve', request)).rejects.toThrow('CONFLICT')
  expect((await owner.state()).slotReplies).toEqual([declined])
  const alternate = { ...request, start: start + step }
  const next = await owner.call('reserve', alternate)
  const booking = next.slots[0].booking
  expect(booking).not.toBe(accept.booking)
  expect(next.slotReplies).toEqual([
    { ...pending, booking, start: alternate.start },
  ])
  const released = await owner.call('release', { ...alternate, booking })
  expect(released.slotReplies ?? []).toEqual([])
  expect((await reviewer.state()).slotReplies ?? []).toEqual([])
  expect(released.declinedSlots).toEqual([{ item: request.id, start }])
  expect((await reviewer.state()).declinedSlots ?? []).toEqual([])
  await expect(owner.call('reserve', request)).rejects.toThrow('CONFLICT')
  const again = await owner.call('reserve', alternate)
  await reviewer.call('replySlot', {
    ...accept,
    booking: again.slots[0].booking,
    response: 'declined',
  })
  await expect(owner.call('reserve', request)).rejects.toThrow('CONFLICT')
  await expect(owner.call('reserve', alternate)).rejects.toThrow('CONFLICT')
  expect((await owner.state()).declinedSlots).toHaveLength(2)
})

it('allows a decline one millisecond before start and closes replies exactly at start', async () => {
  const { owner, reviewer, book } = await team()
  const first = await book('decline')
  const second = await book('boundary', owner, '', start + step)
  vi.mocked(Date.now).mockReturnValue(start - 1)
  const declined = await reviewer.call('replySlot', first.decline)
  expect(declined.slotNotices ?? []).toEqual([])
  expect((await owner.state()).slotReplies).toContainEqual({
    ...first.pending,
    status: 'declined',
  })
  vi.mocked(Date.now).mockReturnValue(start)
  for (const actor of [reviewer, owner])
    expect((await actor.state()).slotReplies).toEqual([second.pending])
  vi.mocked(Date.now).mockReturnValue(start + step)
  for (const reply of [second.accept, second.decline])
    await expect(reviewer.call('replySlot', reply)).rejects.toThrow(
      'INVALID_STATE',
    )
  expect((await owner.state()).slots).toEqual(
    second.booked.slots.filter((slot) => slot.item === second.request.id),
  )
  vi.mocked(Date.now).mockReturnValue(start + 2 * step)
  const expired = await reviewer.state()
  expect(expired.assignedSlots).toEqual([])
  expect(expired.slotNotices ?? []).toEqual([])
})

it('removes declined replies on reassignment and denies the previous reviewer', async () => {
  const { owner, reviewer, book, add } = await team()
  const other = await add('Other', 'reviewer')
  const { request, decline, accept } = await book('reassign')
  await reviewer.call('replySlot', decline)
  await owner.call('assignReviewer', { ...request, reviewer: other.id })
  for (const actor of [owner, reviewer, other])
    expect((await actor.state()).slotReplies ?? []).toEqual([])
  await expect(reviewer.call('replySlot', accept)).rejects.toThrow('FORBIDDEN')
})

it('honors project-only review rights and removes both pending and declined replies on authority loss', async () => {
  const { owner, reviewer, book } = await team('member')
  const { projects } = await owner.call('createProject', {
    name: 'Controlled',
    controlled: true,
  })
  const projectId = projects[0].id
  const member = { projectId, uid: reviewer.id }
  await owner.call('setProjectMember', {
    ...member,
    revision: 1,
    enabled: true,
    role: 'reviewer',
  })
  await owner.call('setAuthority', {
    ...member,
    revision: 2,
    role: 'write',
    limit: 100,
    expires: start + 2 * step,
  })
  const first = await book('project', owner, projectId)
  const second = await book('other', owner, projectId, start + step)
  expect((await reviewer.state()).slotReplies).toEqual([
    first.pending,
    second.pending,
  ])
  await reviewer.call('replySlot', first.decline)
  await owner.call('setAuthority', {
    ...member,
    revision: 3,
    role: 'write',
    limit: 0,
    expires: 0,
  })
  await expect(reviewer.call('replySlot', second.accept)).rejects.toThrow(
    'FORBIDDEN',
  )
  expect((await reviewer.state()).slotNotices).toEqual([
    { id: expect.stringMatching(/^[a-f0-9]{32}$/), start: start + step },
  ])
  for (const actor of [owner, reviewer])
    expect((await actor.state()).slotReplies ?? []).toEqual([])
})

it.each(['pending', 'accepted'])(
  'reserves room to release a %s slot above ordinary capacity',
  async (expected) => {
    const { reviewer, book, owner } = await team()
    const { accept, booked } = await book('capacity')
    if (expected === 'accepted') await reviewer.call('replySlot', accept)
    const db = new DatabaseSync(join(dir, booked.code + '.sqlite'))
    try {
      db.exec('CREATE TABLE padding (bytes BLOB)')
      const page = Number(db.prepare('PRAGMA page_size').get()!.page_size)
      const size =
        Number(db.prepare('PRAGMA page_count').get()!.page_count) * page
      db.prepare('INSERT INTO padding VALUES (zeroblob(?))').run(
        3750 * 1024 - size,
      )
    } finally {
      db.close()
    }
    if (expected === 'pending')
      await expect(reviewer.call('replySlot', accept)).rejects.toThrow(
        'CAPACITY',
      )
    const reply = await reviewer.call('replySlot', {
      ...accept,
      expected,
      response: 'declined',
    })
    expect(reply.slotReplies?.[0].status).toBe('declined')
    expect((await owner.state()).slots).toHaveLength(0)
  },
)

async function schedulingTeam() {
  const group = await team()
  const { owner, add, reviewer } = group
  const author = await add('Author', 'member')
  const create = async (source: string) => {
    const { items } = await author.call('create', { ...sample, source })
    return {
      id: items.find((item) => item.source === source)!.id,
      version: 1,
      revision: 1,
    }
  }
  const source = await create('Private prerequisite')
  const target = await create('Review target')
  await owner.call('setDependency', {
    ...target,
    requires: source.id,
    enabled: true,
  })
  const entry = { ...target, revision: 2, start, reviewer: reviewer.id }
  return { ...group, author, create, source, entry }
}

it('rolls back all assignments and reservations when a later plan entry is blocked', async () => {
  const { owner, reviewer, add, create, source, entry } = await schedulingTeam()
  const peer = await add('Peer', 'reviewer')
  const ready = { ...(await create('Ready')), start, reviewer: peer.id }
  const before = await owner.state()
  const plan = { entries: [ready, entry] }
  await expect(owner.call('planReviews', plan)).rejects.toThrow(
    'DEPENDENCY_BLOCKED',
  )
  const rejected = await owner.state()
  expect(rejected.items).toEqual(before.items)
  expect(rejected.slots).toEqual([])
  for (const actor of [reviewer, peer]) {
    const scoped = await actor.state()
    expect(scoped.assignedSlots).toEqual([])
    expect(scoped.items).toEqual([])
  }
  await owner.call('verify', source)
  const accepted = await owner.call('planReviews', plan)
  expect(accepted.slots.map((slot) => slot.item).sort()).toEqual(
    [ready.id, entry.id].sort(),
  )
}, 15000)

it('rejects a direct reservation until the assigned item has verified prerequisites', async () => {
  const { owner, reviewer, source, entry } = await schedulingTeam()
  const assigned = await owner.call('assignReviewer', entry)
  const request = { ...entry, revision: 3 }
  await expect(owner.call('reserve', request)).rejects.toThrow(
    'DEPENDENCY_BLOCKED',
  )
  const blocked = await owner.state()
  expect(blocked.items).toEqual(assigned.items)
  expect(blocked.slots).toEqual([])
  expect((await reviewer.state()).assignedSlots).toEqual([])
  await owner.call('verify', source)
  const booked = await owner.call('reserve', request)
  expect(booked.slots).toHaveLength(1)
  expect((await owner.call('reserve', request)).slots).toEqual(booked.slots)
}, 15000)

it.each(['pending', 'accepted'])(
  'frees the %s hold on prerequisite loss without reviving old reservations or replies',
  async (status) => {
    const { owner, author, reviewer, book, source, entry } =
      await schedulingTeam()
    const other = await book('Independent', owner, '', start + step)
    await owner.call('verify', source)
    const booked = await owner.call('planReviews', { entries: [entry] })
    const request = { ...entry, revision: 3 }
    const { id } = entry
    const { booking } = booked.slots.find((slot) => slot.item === id)!
    const accept = { id, booking, expected: 'pending', response: 'accepted' }
    const decline = { ...accept, expected: status, response: 'declined' }
    if (status === 'accepted') await reviewer.call('replySlot', accept)
    const before = booked.items.find((item) => item.id === id)!
    const lost = await owner.call('changes', {
      ...source,
      revision: 2,
      note: 'Private correction',
    })
    const released = lost.items.find((item) => item.id === id)!
    expect(released).toMatchObject({
      ...before,
      updated: expect.any(String),
      history: [
        ...before.history,
        {
          action: 'dependencyRelease',
          actor: 'System',
          note: '',
          version: 1,
          at: expect.any(String),
        },
      ],
    })
    expect(lost.slots).toEqual(other.booked.slots)
    expect(lost.slotReplies).toEqual([other.pending])
    expect(lost.declinedSlots ?? []).toEqual([])
    const assigned = await reviewer.state()
    expect(assigned.assignedSlots).toEqual([
      { item: other.request.id, start: start + step },
    ])
    expect(assigned.slotReplies).toEqual([other.pending])
    expect(assigned.slotNotices).toEqual([
      { id: expect.stringMatching(/^[a-f0-9]{32}$/), start },
    ])
    expect(lost.slotNotices ?? []).toEqual([])
    expect((await author.state()).slotNotices ?? []).toEqual([])
    expect(assigned.dependencies).toEqual([{ id, blocked: true }])
    for (const view of [assigned, await author.state()]) {
      expect(
        view.items.find((item) => item.id === id)?.history.at(-1),
      ).toMatchObject({
        action: 'setDependency',
        actor: 'System',
        note: '',
        version: 1,
      })
      expect(JSON.stringify(view)).not.toContain('dependencyRelease')
    }
    expect(JSON.stringify(assigned)).not.toContain(source.id)
    expect(JSON.stringify(assigned)).not.toContain('Private correction')
    await expect(reviewer.call('replySlot', accept)).rejects.toThrow(
      'DEPENDENCY_BLOCKED',
    )
    await expect(reviewer.call('replySlot', decline)).rejects.toThrow(
      'STALE_VERSION',
    )
    const fresh = { ...request, revision: 4 }
    for (const retry of [request, fresh])
      await expect(owner.call('reserve', retry)).rejects.toThrow(
        'DEPENDENCY_BLOCKED',
      )
    const replacement = await book('Can use freed time')
    await owner.call('release', {
      ...replacement.request,
      booking: replacement.accept.booking,
    })
    await author.call('revise', {
      ...source,
      revision: 3,
      ...sample,
      source: 'Private prerequisite',
      evidence: 'Revised synthetic',
    })
    const restored = await owner.call('verify', {
      id: source.id,
      version: 2,
      revision: 4,
    })
    expect(restored.slots).toEqual(other.booked.slots)
    expect(restored.slotReplies).toEqual([other.pending])
    expect(restored.items.find((item) => item.id === id)).toEqual(released)
    await expect(owner.call('reserve', request)).rejects.toThrow(
      'STALE_VERSION',
    )
    await expect(reviewer.call('replySlot', accept)).rejects.toThrow(
      'STALE_VERSION',
    )
    const renewed = await owner.call('reserve', fresh)
    const active = renewed.slots.find((slot) => slot.item === id)!
    expect(active.booking).not.toBe(booking)
    expect(renewed.slotReplies).toContainEqual({
      item: id,
      booking: active.booking,
      start,
      status: 'pending',
    })
    await expect(owner.call('release', { ...fresh, booking })).rejects.toThrow(
      'STALE_VERSION',
    )
    await expect(reviewer.call('replySlot', decline)).rejects.toThrow(
      'STALE_VERSION',
    )
    expect((await owner.state()).slots).toEqual(renewed.slots)
  },
  20000,
)

it('repairs a blocked legacy hold without a booking column once, even when the reviewer reads first', async () => {
  const { owner, reviewer, add, source, entry } = await schedulingTeam()
  await owner.call('verify', source)
  const view = await owner.call('planReviews', { entries: [entry] })
  const db = new DatabaseSync(join(dir, view.code + '.sqlite'))
  try {
    db.exec('ALTER TABLE review_slots DROP COLUMN booking')
    db.prepare(
      "UPDATE work_items SET data=json_set(data,'$.state','changes') WHERE id=?",
    ).run(source.id)
  } finally {
    db.close()
  }
  const assigned = await reviewer.state()
  expect(assigned.assignedSlots).toEqual([])
  expect(assigned.slotReplies ?? []).toEqual([])
  expect(assigned.slotNotices).toEqual([
    { id: expect.stringMatching(/^[a-f0-9]{32}$/), start },
  ])
  const repaired = await owner.state()
  expect(repaired.slots).toEqual([])
  const item = repaired.items.find((row) => row.id === entry.id)!
  expect(item.history).toHaveLength(4)
  expect(item.history.at(-1)).toMatchObject({
    action: 'dependencyRelease',
    actor: 'System',
    note: '',
    version: 1,
  })
  expect((await owner.state()).items).toEqual(repaired.items)
  const clear = await owner.call('release', {
    ...entry,
    revision: 4,
    booking: 'legacy',
  })
  expect(clear.slots).toEqual([])
  expect(clear.items).toEqual(repaired.items)
  const next = await add('Replacement', 'reviewer')
  await owner.call('assignReviewer', {
    ...entry,
    revision: 4,
    reviewer: next.id,
  })
  const reassigned = await next.state()
  expect(reassigned.items[0].history[3]).toEqual({
    ...item.history[3],
    action: 'setDependency',
  })
  expect(JSON.stringify(reassigned)).not.toContain('dependencyRelease')
  expect(JSON.stringify(reassigned)).not.toContain(source.id)
}, 15000)

it('keeps an earlier decline when a transitive prerequisite cancels a later booking', async () => {
  const { owner, author, reviewer, source, entry, create } =
    await schedulingTeam()
  const root = await create('Original')
  await owner.call('setDependency', {
    ...source,
    requires: root.id,
    enabled: true,
  })
  await owner.call('verify', root)
  await owner.call('verify', { ...source, revision: 2 })
  const planned = await owner.call('planReviews', { entries: [entry] })
  await reviewer.call('replySlot', {
    id: entry.id,
    booking: planned.slots[0].booking,
    response: 'declined',
    expected: 'pending',
  })
  const later = { ...entry, revision: 3, start: start + step }
  await owner.call('reserve', later)
  const changed = await author.call('revise', {
    ...root,
    revision: 2,
    ...sample,
    source: 'Original',
    evidence: 'Updated',
  })
  expect(changed.items.find((item) => item.id === source.id)).toMatchObject({
    state: 'pending',
    version: 2,
  })
  const affected = changed.items.find((item) => item.id === entry.id)!
  expect(affected.history.at(-1)?.action).toBe('setDependency')
  expect(affected.history).toHaveLength(4)
  const lost = await owner.state()
  expect(
    lost.items.find((item) => item.id === entry.id)?.history.at(-1),
  ).toEqual({
    ...affected.history.at(-1),
    action: 'dependencyRelease',
  })
  expect(lost.slots).toEqual([])
  expect(lost.slotReplies ?? []).toEqual([])
  expect(lost.declinedSlots).toEqual([{ item: entry.id, start }])
  await owner.call('verify', { id: root.id, version: 2, revision: 3 })
  const restored = await owner.call('verify', {
    id: source.id,
    version: 2,
    revision: 4,
  })
  expect(restored.slots).toEqual([])
  await expect(
    owner.call('reserve', { ...entry, revision: 4 }),
  ).rejects.toThrow('CONFLICT')
  const booked = await owner.call('reserve', { ...later, revision: 4 })
  expect(booked.slots).toHaveLength(1)
  expect(booked.slots[0].start).toBe(later.start)
}, 15000)

it('keeps a standalone decline across dependency edits including a legacy response-only workspace', async () => {
  const { owner, reviewer, book, add } = await team()
  const author = await add('Author', 'member')
  const source = 'Verified prerequisite'
  const created = await author.call('create', { ...sample, source })
  const requires = created.items[0].id
  await owner.call('verify', { id: requires, version: 1, revision: 1 })
  const { request, decline, pending } = await book('Declined review')
  await reviewer.call('replySlot', decline)
  const { id, version, revision } = request
  const linked = await owner.call('setDependency', {
    id,
    version,
    revision,
    requires,
    enabled: true,
  })
  const expected = [{ ...pending, status: 'declined' }]
  const checkDecline = async (next: number) => {
    const state = await owner.state()
    expect(state.slots).toEqual([])
    expect(state.declinedSlots).toEqual([{ item: id, start }])
    expect(state.slotReplies).toEqual(expected)
    expect((await reviewer.state()).slotReplies).toEqual(expected)
    await expect(
      owner.call('reserve', { ...request, revision: next }),
    ).rejects.toThrow('CONFLICT')
  }
  expect(linked.dependencies).toContainEqual({
    id,
    requires: [requires],
    blocked: false,
  })
  await checkDecline(revision + 1)
  const db = new DatabaseSync(join(dir, linked.code + '.sqlite'))
  try {
    db.exec('DROP TABLE review_declines')
  } finally {
    db.close()
  }
  await owner.call('setDependency', {
    id,
    version,
    revision: revision + 1,
    requires,
    enabled: false,
  })
  await checkDecline(revision + 2)
  const other = await owner.call('reserve', {
    ...request,
    revision: revision + 2,
    start: start + step,
  })
  expect(other.slots[0].start).toBe(start + step)
  expect(other.declinedSlots).toEqual([{ item: id, start }])
}, 15000)

const noticeId = /^[a-f0-9]{32}$/

it('delivers each cancellation privately and dismisses only the authenticated recipient’s matching notice', async () => {
  const { owner, reviewer, add, book } = await team()
  const author = await add('Author', 'member')
  const peer = await add('Peer', 'reviewer')
  const { request, accept } = await book('Private assignment', author)
  const release = { ...request, booking: accept.booking }
  await owner.call('release', release)
  const first = (await reviewer.state()).slotNotices
  expect(first).toEqual([{ id: expect.stringMatching(noticeId), start }])
  const { id } = first![0]
  expect(id).not.toBe(accept.booking)
  await owner.call('release', release)
  expect((await reviewer.state()).slotNotices).toEqual(first)
  for (const actor of [owner, peer, author]) {
    expect(JSON.stringify(await actor.state())).not.toContain(id)
    const result = await actor.call('dismissSlotNotice', { id })
    expect(result.slotNotices ?? []).toEqual([])
    expect(JSON.stringify(result)).not.toContain(id)
  }
  await expect(
    peer.call('dismissSlotNotice', { id, actorId: reviewer.id }),
  ).rejects.toThrow('UNAUTHORIZED')
  for (const payload of [
    {},
    { id: 'bad' },
    { id: 'A'.repeat(32) },
    { id: 123 },
    { id, uid: reviewer.id },
    { id, start },
  ])
    await expect(reviewer.call('dismissSlotNotice', payload)).rejects.toThrow(
      'INVALID_INPUT',
    )
  expect((await reviewer.state()).slotNotices).toEqual(first)
  const next = await owner.call('reserve', request)
  const booking = next.slots[0].booking
  expect(
    (await reviewer.call('replySlot', { ...accept, booking })).slotNotices,
  ).toEqual(first)
  await owner.call('release', { ...request, booking })
  const both = (await reviewer.state()).slotNotices!
  expect(both).toEqual([
    { id: expect.stringMatching(noticeId), start },
    first![0],
  ])
  expect(both[0].id).not.toBe(id)
  expect(both[0].id).not.toBe(booking)
  for (let attempt = 0; attempt < 2; attempt++) {
    const dismissed = await reviewer.call('dismissSlotNotice', { id })
    expect(dismissed.slotNotices).toEqual([both[0]])
  }
  const state = await owner.state()
  expect(JSON.stringify(state)).not.toContain(id)
  expect(JSON.stringify(state)).not.toContain(both[0].id)
  expect(
    (await reviewer.call('dismissSlotNotice', { id: both[0].id }))
      .slotNotices ?? [],
  ).toEqual([])
}, 20000)

it('notifies the displaced reviewer without exposing the reassigned item or its new reviewer', async () => {
  const { owner, reviewer, add, book } = await team()
  const peer = await add('Peer', 'reviewer')
  const { request, accept } = await book('Hidden after reassignment')
  await reviewer.call('replySlot', accept)
  await owner.call('assignReviewer', { ...request, reviewer: peer.id })
  const old = await reviewer.state()
  expect(old.items).toEqual([])
  expect(old.assignedSlots).toEqual([])
  expect(old.slotNotices).toEqual([
    { id: expect.stringMatching(noticeId), start },
  ])
  for (const value of [request.id, accept.booking, 'Hidden after reassignment'])
    expect(JSON.stringify(old)).not.toContain(value)
  const replacement = await peer.state()
  expect(replacement.items[0].id).toBe(request.id)
  expect(replacement.slotNotices ?? []).toEqual([])
  expect(JSON.stringify(replacement)).not.toContain(old.slotNotices![0].id)
}, 15000)

it('expires a cancellation at the original end even if the reviewer was demoted and signed back in', async () => {
  const { owner, reviewer, book } = await team()
  await book('Demotion')
  vi.mocked(Date.now).mockReturnValue(start)
  await owner.call('setRole', {
    ...memberGuard(await owner.state(), reviewer.id),
    role: 'viewer',
  })
  const viewer = await reviewer.login()
  const state = await viewer.state()
  expect(state.actor.role).toBe('viewer')
  expect(state.items).toEqual([])
  expect(state.slotNotices).toEqual([
    { id: expect.stringMatching(noticeId), start },
  ])
  vi.mocked(Date.now).mockReturnValue(start + step - 1)
  expect((await viewer.state()).slotNotices).toEqual(state.slotNotices)
  vi.mocked(Date.now).mockReturnValue(start + step)
  expect((await viewer.state()).slotNotices ?? []).toEqual([])
}, 15000)

it('retains the newest 48 notices per reviewer and clears them permanently on removal', async () => {
  const { owner, reviewer, add, book } = await team()
  const peer = await add('Peer', 'reviewer')
  const { request, accept, booked } = await book('Retention')
  await owner.call('release', { ...request, booking: accept.booking })
  const oldest = (await reviewer.state()).slotNotices![0]
  const db = new DatabaseSync(join(dir, booked.code + '.sqlite'))
  try {
    const put = db.prepare(
      'INSERT INTO review_notices(uid,id,start) VALUES(?,?,?)',
    )
    const peerNotice = { id: randomUUID().replaceAll('-', ''), start }
    put.run(peer.id, peerNotice.id, start)
    for (let i = 1; i < 48; i++)
      put.run(reviewer.id, randomUUID().replaceAll('-', ''), start + i * step)
    const previous = (await reviewer.state()).slotNotices!
    expect(previous).toHaveLength(48)
    expect(previous.at(-1)).toEqual(oldest)
    const next = await owner.call('reserve', request)
    await owner.call('release', { ...request, booking: next.slots[0].booking })
    const latest = (await reviewer.state()).slotNotices!
    expect(latest).toHaveLength(48)
    expect(latest[0]).toEqual({ id: expect.stringMatching(noticeId), start })
    expect(latest.slice(1)).toEqual(previous.slice(0, 47))
    const count = () =>
      db
        .prepare('SELECT count(*) n FROM review_notices WHERE uid=?')
        .get(reviewer.id)!.n
    expect(count()).toBe(48)
    await owner.call('remove', memberGuard(await owner.state(), reviewer.id))
    expect(count()).toBe(0)
    expect((await peer.state()).slotNotices).toEqual([peerNotice])
  } finally {
    db.close()
  }
}, 15000)

it('skips the assigned reviewer’s own decisions and notifies once when the owner decides instead', async () => {
  const { owner, reviewer, add, book } = await team()
  const author = await add('Author', 'member')
  for (const action of ['verify', 'changes', 'decline']) {
    const { request, accept } = await book('Personal ' + action)
    await reviewer.call('replySlot', accept)
    const decision = await reviewer.call(action, {
      id: request.id,
      version: request.version,
      revision: request.revision,
      ...(action === 'changes' && { note: 'Needs correction' }),
    })
    expect(decision.assignedSlots).toEqual([])
    expect(decision.slotNotices ?? []).toEqual([])
    expect((await reviewer.state()).slotNotices ?? []).toEqual([])
  }
  const { request, accept } = await book('External decision', author)
  await reviewer.call('replySlot', accept)
  const command = {
    id: request.id,
    version: request.version,
    revision: request.revision,
    requestId: randomUUID(),
  }
  await owner.call('verify', command)
  const notices = (await reviewer.state()).slotNotices
  expect(notices).toEqual([{ id: expect.stringMatching(noticeId), start }])
  await owner.call('verify', command)
  expect((await reviewer.state()).slotNotices).toEqual(notices)
  await reviewer.call('dismissSlotNotice', { id: notices![0].id })
  expect((await reviewer.state()).slotNotices ?? []).toEqual([])
}, 20000)

it('uses the first decision after a legacy hold to distinguish personal and external cancellation', async () => {
  const { owner, reviewer, add, book } = await team()
  const author = await add('Author', 'member')
  const own = await book('Own decision', author)
  const external = await book('External decision', author, '', start + step)
  const db = new DatabaseSync(join(dir, own.booked.code + '.sqlite'))
  try {
    // Earlier workspaces could retain raw bookings after later history changes.
    db.exec(
      'CREATE TEMP TABLE legacy AS SELECT * FROM review_slots; DELETE FROM review_slots',
    )
    await reviewer.call('verify', own.request)
    await owner.call('changes', {
      ...own.request,
      revision: 3,
      note: 'Needs correction',
    })
    await owner.call('verify', external.request)
    await reviewer.call('changes', {
      ...external.request,
      revision: 3,
      note: 'Correction requested',
    })
    db.exec('INSERT INTO review_slots SELECT * FROM legacy')
    const repaired = await reviewer.state()
    expect(repaired.assignedSlots).toEqual([])
    expect(repaired.slotNotices).toEqual([
      { id: expect.stringMatching(noticeId), start: start + step },
    ])
    expect(db.prepare('SELECT count(*) n FROM review_slots').get()!.n).toBe(0)
    expect((await reviewer.state()).slotNotices).toEqual(repaired.slotNotices)
  } finally {
    db.close()
  }
}, 15000)
