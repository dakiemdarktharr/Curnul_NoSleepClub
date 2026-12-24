import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { execute } from '../server/service'
import type { WorkspaceData } from '../shared/session'

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'curnul-dependencies-'))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

async function account(name: string, fields: object) {
  const { body, cookie } = await execute(
    { ...fields, name, password: randomUUID() },
    '',
    dir,
  )
  if (!body.ok || !body.workspace || !cookie)
    throw Error('Authentication failed')
  const { actor, sessionTag } = body.workspace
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
  const create = async (title: string) => {
    const { items } = await call('create', {
      title,
      source: title,
      evidence: 'Synthetic only',
      role: 'test',
      requestId: randomUUID(),
    })
    return items.find((i) => i.title === title)!.id
  }
  return { id: actor.id, call, create, state: () => call('state') }
}

async function team() {
  const owner = await account('Owner', {
    action: 'register',
    organization: 'Synthetic dependencies',
  })
  const add = async (name: string, role: string) => {
    const { invite } = await owner.call('invite', { role })
    return account(name, { action: 'join', invite })
  }
  const author = await add('Author', 'member')
  const edge = (
    id: string,
    revision: number,
    requires: string,
    enabled = true,
  ) =>
    owner.call('setDependency', { id, revision, version: 1, requires, enabled })
  return { owner, add, author, edge }
}

const dependency = (w: WorkspaceData, id: string) =>
  w.dependencies?.find((row) => row.id === id)
const ref = (id: string, revision: number) => ({ id, version: 1, revision })

it('blocks both sides of a cycle, then clears each blocker only when the graph or prerequisite changes', async () => {
  const { owner, author, edge } = await team()
  const a = await author.create('First')
  const b = await author.create('Second')
  await edge(a, 1, b)
  const loop = await edge(b, 1, a)
  expect(dependency(loop, a)).toMatchObject({ blocked: true, requires: [b] })
  expect(dependency(loop, b)).toMatchObject({ blocked: true, requires: [a] })
  for (const id of [a, b]) {
    const path = dependency(loop, id)?.cycle
    expect([
      [a, b, a],
      [b, a, b],
    ]).toContainEqual(path)
    await expect(owner.call('verify', ref(id, 2))).rejects.toThrow(
      'DEPENDENCY_BLOCKED',
    )
  }
  expect((await owner.state()).items).toEqual(loop.items)
  const broken = await edge(b, 2, a, false)
  expect(dependency(broken, a)?.cycle).toBeUndefined()
  expect(dependency(broken, a)?.blocked).toBe(true)
  expect(dependency(broken, b)?.blocked).toBeFalsy()
  const ready = await owner.call('verify', ref(b, 3))
  expect(dependency(ready, a)).toMatchObject({ requires: [b], blocked: false })
  expect((await author.state()).dependencies ?? []).toEqual([])
  const complete = await owner.call('verify', ref(a, 2))
  expect(complete.items.every((item) => item.state === 'verified')).toBe(true)
})

it('rechecks every direct prerequisite at verification even after a reviewer read an unblocked snapshot', async () => {
  const { owner, author, edge } = await team()
  const a = await author.create('Result')
  const b = await author.create('First prerequisite')
  const c = await author.create('Second prerequisite')
  await edge(a, 1, b)
  await edge(a, 2, c)
  const first = await owner.call('verify', ref(b, 1))
  expect(dependency(first, a)?.blocked).toBe(true)
  await expect(owner.call('verify', ref(a, 3))).rejects.toThrow(
    'DEPENDENCY_BLOCKED',
  )
  const ready = await owner.call('verify', ref(c, 1))
  expect(dependency(ready, a)?.blocked).toBe(false)
  const reopened = await owner.call('changes', {
    ...ref(b, 2),
    note: 'Please revise',
  })
  expect(dependency(reopened, a)?.blocked).toBe(true)
  await expect(owner.call('verify', ref(a, 3))).rejects.toThrow(
    'DEPENDENCY_BLOCKED',
  )
  const removed = await edge(a, 3, b, false)
  expect(dependency(removed, a)).toMatchObject({
    requires: [c],
    blocked: false,
  })
  await expect(owner.call('verify', ref(a, 3))).rejects.toThrow('STALE_VERSION')
  const verified = await owner.call('verify', ref(a, 4))
  expect(verified.items.find((i) => i.id === a)?.state).toBe('verified')
})

it('reveals only a blocked flag to the author and assigned reviewer, without counting edge edits as activity', async () => {
  const { owner, add, author, edge } = await team()
  const reviewer = await add('Assigned reviewer', 'reviewer')
  const viewer = await add('Observer', 'viewer')
  const a = await author.create('Reviewable')
  const title = 'Private prerequisite'
  const b = await owner.create(title)
  await owner.call('assignReviewer', { ...ref(a, 1), reviewer: reviewer.id })
  const start = (Math.floor(Date.now() / 1_800_000) + 2) * 1_800_000
  const reserved = await owner.call('reserve', {
    ...ref(a, 2),
    reviewer: reviewer.id,
    start,
  })
  expect(reserved.slots).toHaveLength(1)
  const before = await author.call('profile')
  const ownerBefore = await owner.call('profile')
  const request = { ...ref(a, 2), requires: b, enabled: true }
  for (const actor of [author, reviewer, viewer])
    await expect(actor.call('setDependency', request)).rejects.toThrow(
      'FORBIDDEN',
    )
  expect((await owner.state()).slots).toEqual(reserved.slots)
  await expect(edge(a, 2, b)).rejects.toThrow('STALE_VERSION')
  const old = reserved.slots[0].booking
  const fields = { ...ref(a, 2), reviewer: reviewer.id, start }
  await owner.call('release', { ...fields, booking: old })
  const renewed = await owner.call('reserve', fields)
  const booking = renewed.slots[0].booking
  expect(booking).not.toBe(old)
  await expect(
    owner.call('setDependency', { ...request, booking: old }),
  ).rejects.toThrow('STALE_VERSION')
  expect((await owner.state()).slots).toEqual(renewed.slots)
  const linked = await owner.call('setDependency', { ...request, booking })
  expect(linked.slots).toEqual([])
  expect((await reviewer.state()).assignedSlots).toEqual([])
  expect(dependency(linked, a)).toMatchObject({ blocked: true, requires: [b] })
  for (const actor of [author, reviewer]) {
    const view = await actor.call('profile')
    expect(view.dependencies).toEqual([{ id: a, blocked: true }])
    expect(view.items.map((i) => i.id)).toEqual([a])
    expect(view.items[0].history.at(-1)).toMatchObject({
      action: 'setDependency',
      note: '',
    })
    expect(JSON.stringify(view)).not.toContain(b)
    expect(JSON.stringify(view)).not.toContain(title)
  }
  expect((await viewer.state()).dependencies ?? []).toEqual([])
  await expect(reviewer.call('verify', ref(a, 3))).rejects.toThrow(
    'DEPENDENCY_BLOCKED',
  )
  await edge(a, 3, b, false)
  expect((await reviewer.state()).dependencies ?? []).toEqual([])
  expect((await owner.call('profile')).activity).toEqual(ownerBefore.activity)
  expect((await author.call('profile')).activity).toEqual(before.activity)
  await reviewer.call('verify', ref(a, 4))
}, 15000)

it('rejects stale, unknown, duplicate and invalid edits without advancing history', async () => {
  const { owner, author, edge } = await team()
  const a = await author.create('Primary')
  const b = await author.create('Required')
  const before = await owner.state()
  await expect(edge(a, 1, a)).rejects.toThrow('INVALID_INPUT')
  await expect(edge(a, 1, randomUUID())).rejects.toThrow('NOT_FOUND')
  await expect(edge(randomUUID(), 1, b)).rejects.toThrow('NOT_FOUND')
  await expect(edge(a, 1, b, false)).rejects.toThrow('INVALID_STATE')
  const input = { ...ref(a, 1), requires: b, enabled: true }
  for (const fields of [
    { enabled: 'yes' },
    { note: 'Private fixture' },
    { requires: '' },
    { revision: 1.5 },
    { version: '1' },
  ])
    await expect(
      owner.call('setDependency', { ...input, ...fields }),
    ).rejects.toThrow('INVALID_INPUT')
  await expect(
    owner.call('setDependency', { ...input, version: 2 }),
  ).rejects.toThrow('STALE_VERSION')
  expect((await owner.state()).items).toEqual(before.items)
  const added = await edge(a, 1, b)
  await expect(edge(a, 1, b, false)).rejects.toThrow('STALE_VERSION')
  await expect(edge(a, 2, b)).rejects.toThrow('INVALID_STATE')
  expect((await owner.state()).items).toEqual(added.items)
  await edge(a, 2, b, false)
  await owner.call('verify', ref(a, 3))
  await expect(edge(a, 4, b)).rejects.toThrow('INVALID_STATE')
})

it('keeps all twelve direct prerequisites intact when an additional edit exceeds the limit', async () => {
  const { owner, author, edge } = await team()
  const id = await author.create('Aggregate')
  const prerequisites: string[] = []
  for (let i = 0; i < 12; i++) {
    const target = await author.create('Required ' + i)
    prerequisites.push(target)
    await edge(id, i + 1, target)
  }
  const extra = await author.create('Additional')
  await expect(edge(id, 13, extra)).rejects.toThrow('INVALID_INPUT')
  const current = await owner.state()
  expect(current.items.find((item) => item.id === id)?.history).toHaveLength(13)
  expect(dependency(current, id)?.requires?.slice().sort()).toEqual(
    prerequisites.sort(),
  )
}, 15000)

it('rolls back an edge deletion when its history event fails to persist', async () => {
  const { owner, author, edge } = await team()
  const a = await author.create('Deliverable')
  const b = await author.create('Gate')
  const linked = await edge(a, 1, b)
  const db = new DatabaseSync(join(dir, linked.code + '.sqlite'))
  try {
    db.exec(`CREATE TRIGGER fail_dependency BEFORE INSERT ON work_history
      WHEN json_extract(NEW.event, '$.action')='setDependency'
      BEGIN SELECT RAISE(ABORT,'simulated history failure'); END`)
    await expect(edge(a, 2, b, false)).rejects.toThrow()
    const after = await owner.state()
    expect(after.items).toEqual(linked.items)
    expect(after.dependencies).toEqual(linked.dependencies)
    expect(after.audit).toEqual(linked.audit)
    await expect(owner.call('verify', ref(a, 2))).rejects.toThrow(
      'DEPENDENCY_BLOCKED',
    )
    db.exec('DROP TRIGGER fail_dependency')
    await edge(a, 2, b, false)
  } finally {
    db.close()
  }
})

it('rejects expired targets and repairs missing links without removing active prerequisites', async () => {
  const { owner, author, edge } = await team()
  const a = await author.create('Invoice')
  const b = await author.create('First')
  const c = await author.create('Second')
  const d = await author.create('Expired')
  await edge(a, 1, b)
  const added = await edge(a, 2, c)
  const db = new DatabaseSync(join(dir, added.code + '.sqlite'))
  try {
    db.prepare(
      "UPDATE work_items SET data=json_set(data,'$.state','expired') WHERE id=?",
    ).run(d)
    db.prepare(
      'UPDATE work_dependencies SET requires=? WHERE item=? AND requires=?',
    ).run(randomUUID(), a, c)
  } finally {
    db.close()
  }
  await expect(edge(a, 3, d)).rejects.toThrow('INVALID_STATE')
  const repair = { ...ref(a, 3), requires: null, enabled: false }
  await expect(author.call('setDependency', repair)).rejects.toThrow(
    'FORBIDDEN',
  )
  const result = await owner.call('setDependency', repair)
  expect(dependency(result, a)).toEqual({ id: a, blocked: true, requires: [b] })
  await expect(owner.call('verify', ref(a, 4))).rejects.toThrow(
    'DEPENDENCY_BLOCKED',
  )
  await expect(
    owner.call('setDependency', { ...repair, revision: 4 }),
  ).rejects.toThrow('INVALID_STATE')
  await edge(a, 4, b, false)
  await expect(owner.call('verify', ref(a, 4))).rejects.toThrow('STALE_VERSION')
  await owner.call('verify', ref(a, 5))
})
