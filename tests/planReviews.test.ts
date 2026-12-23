import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, it, expect } from 'vitest'
import type { Actor } from '../shared/work'
import { planReviews } from '../server/planReviews'
import { execute } from '../server/service'
import { mutateProject } from '../server/projects'
import { assignedSlots, reservations } from '../server/reservations'
import { assignReviewer } from '../server/scope'
import { initWork, work, snapshot } from '../server/work'

const owner: Actor = { id: 'o', name: 'Owner', role: 'owner' }
const author: Actor = { id: 'a', name: 'Author', role: 'member' }
const reviewer: Actor = { id: 'r', name: 'Reviewer', role: 'reviewer' }
const local: Actor = { id: 'b', name: 'Local', role: 'member' }
const step = 1800000
const start = (Math.floor(Date.now() / step) + 2) * step
const sample = {
  title: 'Synthetic summary',
  role: 'write',
  evidence: 'Sample only',
}
let db: DatabaseSync
beforeEach(() => {
  db = new DatabaseSync(':memory:')
  db.exec(
    'CREATE TABLE accounts(id TEXT PRIMARY KEY,name TEXT,role TEXT,enabled INTEGER DEFAULT 1); BEGIN IMMEDIATE',
  )
  initWork(db)
  for (const actor of [owner, author, reviewer, local])
    db.prepare('INSERT INTO accounts(id,name,role) VALUES (?,?,?)').run(
      actor.id,
      actor.name,
      actor.role,
    )
})
afterEach(() => db.close())

function entry(source: string, projectId = '', user = author) {
  const { id, version } = work(db, user, 'create', {
    ...sample,
    source,
    projectId,
  })
  return { id, version, revision: 1, reviewer: reviewer.id, start }
}
function plan(entries: unknown, actor = owner) {
  return planReviews(db, actor, { action: 'planReviews', entries })
}
function untouched() {
  expect(reservations(db, owner)).toEqual([])
  for (const item of snapshot(db, owner).items) {
    expect(item.history).toHaveLength(1)
    expect(item.assignedReviewer).toBeUndefined()
  }
}

it('accepts twelve simultaneous bookings for distinct reviewers at the new assignment revisions', () => {
  const entries = Array.from({ length: 12 }, (_, i) => {
    const uid = 'reviewer' + i
    db.prepare(
      "INSERT INTO accounts(id,name,role) VALUES (?,?,'reviewer')",
    ).run(uid, uid)
    return { ...entry('s' + i), reviewer: uid }
  })
  expect(() => plan([...entries, entry('extra')])).toThrow('INVALID_INPUT')
  untouched()
  plan(entries)
  expect(reservations(db, owner).map((s) => s.item)).toEqual(
    entries.map((e) => e.id).sort(),
  )
  expect(() => plan(entries)).toThrow('STALE_VERSION')
  expect(reservations(db, owner)).toHaveLength(12)
})

it('rejects malformed, duplicate, past, stale, unauthorized and self-review entries atomically', () => {
  const a = entry('a'),
    b = entry('b'),
    self = entry('self', '', reviewer)
  for (const invalid of [
    [],
    {},
    [null],
    [a, a],
    [a, { ...b, reviewer: '' }],
    [a, { ...b, start: start + step }],
    [{ ...a, start: start - 3 * step }],
    [{ ...b, start: start + 1 }],
    [{ ...b, start: start + 15 * 86400000 }],
  ])
    expect(() => plan(invalid)).toThrow('INVALID_INPUT')
  expect(() => plan([a, { ...b, version: 2 }])).toThrow('STALE_VERSION')
  expect(() => plan([a, { ...b, revision: 2 }])).toThrow('STALE_VERSION')
  expect(() => plan([a, { ...b, id: 'unknown' }])).toThrow('NOT_FOUND')
  expect(() => plan([a, self])).toThrow('SELF_REVIEW')
  expect(() => plan([a, b])).toThrow('CONFLICT')
  expect(() => plan([a], reviewer)).toThrow('FORBIDDEN')
  db.exec("UPDATE accounts SET enabled=0 WHERE id='r'")
  expect(() => plan([a])).toThrow('FORBIDDEN')
  untouched()
  db.exec("UPDATE accounts SET enabled=0 WHERE id='o'")
  expect(() => plan([a])).toThrow('FORBIDDEN')
})

it('preserves prior bookings and rejects assigned or completed items at current revision', () => {
  const a = entry('a'),
    b = entry('b'),
    c = entry('c'),
    d = entry('d')
  plan([a])
  const existing = reservations(db, owner)
  assignReviewer(db, owner, b)
  work(db, owner, 'verify', d)
  for (const entry of [a, b, d])
    expect(() =>
      plan([{ ...entry, revision: 2, start: start + step }]),
    ).toThrow('INVALID_STATE')
  expect(() => plan([c])).toThrow('CONFLICT')
  expect(reservations(db, owner)).toEqual(existing)
  expect(
    snapshot(db, owner).items.find((i) => i.id === c.id)?.history,
  ).toHaveLength(1)
})

it('uses live project roles for both reviewer and author and never grants workspace review privileges', () => {
  const projectId = mutateProject(db, owner, {
    action: 'createProject',
    name: 'Sample',
  })
  const add = (uid: string, role: string, revision: number) =>
    mutateProject(db, owner, {
      action: 'setProjectMember',
      enabled: true,
      uid,
      role,
      projectId,
      revision,
    })
  add(author.id, 'member', 1)
  add(local.id, 'reviewer', 2)
  add(reviewer.id, 'member', 3)
  const a = entry('a'),
    b = entry('b', projectId)
  expect(() => plan([a, b])).toThrow('FORBIDDEN')
  expect(() => plan([{ ...a, reviewer: local.id }])).toThrow('FORBIDDEN')
  untouched()
  plan([{ ...b, reviewer: local.id }])
  expect(reservations(db, owner)[0].reviewer).toBe(local.id)
  const ownSlots = () => assignedSlots(db, local, snapshot(db, local).items)
  expect(ownSlots()).toEqual([{ item: b.id, start }])
  expect(assignedSlots(db, local, [])).toEqual([])
  expect(assignedSlots(db, author, snapshot(db, author).items)).toEqual([])
  const c = entry('c', projectId)
  mutateProject(db, owner, {
    action: 'setProjectRole',
    role: 'viewer',
    uid: author.id,
    projectId,
    revision: 4,
  })
  expect(() => plan([a, { ...c, reviewer: local.id, revision: 2 }])).toThrow(
    'FORBIDDEN',
  )
  expect(ownSlots()).toEqual([])
  expect(reservations(db, owner)).toEqual([])
  expect(
    snapshot(db, owner).items.find((i) => i.id === a.id)?.history,
  ).toHaveLength(1)
})

it('commits only a denial on conflict and logs each successful assignment and booking through the service', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'curnul-plan-'))
  try {
    const registered = await execute(
      {
        action: 'register',
        name: 'Demo Owner',
        organization: 'Sample',
        password: randomUUID(),
      },
      '',
      dir,
    )
    if (!registered.body.ok || !registered.body.workspace || !registered.cookie)
      throw Error('register')
    const { actor, sessionTag } = registered.body.workspace
    const call = async (action: string, fields: object = {}) => {
      const { body } = await execute(
        { action, ...fields, actorId: actor.id, sessionTag },
        registered.cookie!,
        dir,
      )
      if (!body.ok) throw Error(body.error)
      if (!body.workspace) throw Error('missing workspace')
      return { ...body, workspace: body.workspace }
    }
    const invite = (await call('invite', { role: 'reviewer' })).invite
    const joined = await execute(
      { action: 'join', name: 'Demo Reviewer', password: randomUUID(), invite },
      '',
      dir,
    )
    if (!joined.body.ok || !joined.body.workspace) throw Error('join')
    const uid = joined.body.workspace.actor.id
    await call('create', { ...sample, source: 'first' })
    const { workspace } = await call('create', { ...sample, source: 'second' })
    const entries = workspace.items.map((item) => ({
      id: item.id,
      reviewer: uid,
      start,
      version: item.version,
      revision: item.history.length,
    }))
    await expect(call('planReviews', { entries })).rejects.toThrow('CONFLICT')
    const failed = (await call('state')).workspace
    expect(failed.audit[0]).toMatchObject({
      action: 'planReviews_denied',
      target: 'CONFLICT',
    })
    expect(
      failed.audit.some((log) =>
        ['reserve', 'assignReviewer'].includes(log.action),
      ),
    ).toBe(false)
    expect(failed.slots).toEqual([])
    expect(failed.items.map((i) => i.history.length)).toEqual([1, 1])
    const second = await execute(
      {
        action: 'join',
        name: 'Demo Second',
        password: randomUUID(),
        invite: (await call('invite', { role: 'reviewer' })).invite,
      },
      '',
      dir,
    )
    if (!second.body.ok || !second.body.workspace) throw Error('join')
    entries[1].reviewer = second.body.workspace.actor.id
    const result = (await call('planReviews', { entries })).workspace
    expect(result.slots).toHaveLength(2)
    expect(result.assignedSlots).toEqual([])
    const reviewState = async () => {
      const { body } = await execute({ action: 'state' }, joined.cookie, dir)
      if (!body.ok || !body.workspace) throw Error('state')
      return body.workspace
    }
    const read = await reviewState()
    expect(read.slots).toEqual([])
    expect(read.assignedSlots).toEqual([{ item: entries[0].id, start }])
    await call('assignReviewer', { ...entries[0], revision: 2, reviewer: '' })
    expect((await reviewState()).assignedSlots).toEqual([])
    expect(result.audit.slice(0, 5).map((log) => log.action)).toEqual([
      'planReviews',
      'reserve',
      'assignReviewer',
      'reserve',
      'assignReviewer',
    ])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
