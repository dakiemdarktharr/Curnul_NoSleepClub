import { DatabaseSync } from 'node:sqlite'
import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import type { Actor } from '../shared/work'
import { mutateProject, projects, removeFromProjects } from '../server/projects'
import { initWork, work, snapshot } from '../server/work'
import { assignReviewer, setAmount } from '../server/scope'
import { reserve, reservations, assignedSlots } from '../server/reservations'
import { planReviews } from '../server/planReviews'
import { activity } from '../server/activity'
import { execute } from '../server/service'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'

const owner: Actor = { id: 'o', name: 'Owner', role: 'owner' }
const author: Actor = { id: 'a', name: 'Demo', role: 'member' }
const reviewer: Actor = { id: 'r', name: 'Reviewer', role: 'member' }
const other: Actor = { id: 'b', name: 'Other', role: 'reviewer' }
const now = Date.UTC(2027, 0, 1),
  start = now + 1800000,
  end = start + 1800000
const sample = { title: 'Synthetic summary', role: 'write', evidence: 'Sample' }
let db: DatabaseSync
beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(now)
  db = new DatabaseSync(':memory:')
  db.exec(
    'PRAGMA foreign_keys=ON;PRAGMA trusted_schema=OFF;CREATE TABLE accounts (id TEXT PRIMARY KEY,name TEXT,role TEXT,enabled INTEGER DEFAULT 1);BEGIN IMMEDIATE;',
  )
  for (const actor of [owner, author, reviewer, other])
    db.prepare('INSERT INTO accounts(id,name,role) VALUES(?,?,?)').run(
      actor.id,
      actor.name,
      actor.role,
    )
  initWork(db)
})
afterEach(() => {
  db.close()
  vi.restoreAllMocks()
})
function project(name = 'Controlled', controlled = true) {
  const projectId = mutateProject(db, owner, {
    action: 'createProject',
    name,
    controlled,
  })
  for (const [i, user] of [author, reviewer, other].entries()) {
    mutateProject(db, owner, {
      action: 'setProjectMember',
      projectId,
      uid: user.id,
      enabled: true,
      role: user === author ? 'member' : 'reviewer',
      revision: i + 1,
    })
  }
  return projectId
}
function current(projectId: string, actor = owner) {
  return projects(db, actor).find((p) => p.id === projectId)!
}
function grant(projectId: string, fields: object = {}, actor = owner) {
  mutateProject(db, actor, {
    action: 'setAuthority',
    projectId,
    uid: reviewer.id,
    revision: current(projectId).revision,
    role: 'write',
    limit: 100,
    expires: end,
    ...fields,
  })
}
function create(
  projectId: string,
  source = 'Demo',
  role = 'write',
  actor = author,
) {
  return work(db, actor, 'create', { ...sample, source, projectId, role }).id
}
function item(id: string) {
  return snapshot(db, owner).items.find((i) => i.id === id)!
}
function ref(id: string) {
  const row = item(id)
  return {
    id,
    version: row.version,
    revision: row.history.length,
    reviewer: reviewer.id,
    start,
  }
}
function amount(id: string, value = 100) {
  setAmount(db, owner, { ...ref(id), amount: value })
}
function assign(id: string) {
  assignReviewer(db, owner, ref(id))
}
function booked(id: string) {
  reserve(db, owner, { ...ref(id), action: 'reserve' })
}

it('preserves existing workspace and ordinary project review access on first opt-in', () => {
  const legacy = project('Legacy', false)
  const a = create(legacy),
    b = create('', 'workspace')
  assign(a)
  assignReviewer(db, owner, { ...ref(b), reviewer: other.id })
  booked(a)
  const previous = snapshot(db, reviewer)
  expect(() => amount(a)).toThrow('INVALID_STATE')
  project()
  expect(current(legacy)).not.toHaveProperty('controlled')
  expect(current(legacy)).not.toHaveProperty('authorities')
  expect(snapshot(db, reviewer)).toEqual(previous)
  expect(reservations(db, owner)).toHaveLength(1)
  work(db, reviewer, 'verify', ref(a))
  work(db, other, 'verify', ref(b))
  work(db, owner, 'grant', ref(a))
  expect(item(a).granted).toBe(true)
})

it('validates owner, role, amounts, expiry, revisions and caller-specific authority projections', () => {
  const p = project(),
    id = create(p)
  expect(() => grant(p, {}, reviewer)).toThrow('FORBIDDEN')
  expect(() => grant(p, { uid: author.id })).toThrow('FORBIDDEN')
  for (const bad of [
    { role: 'owner' },
    { limit: -1 },
    { limit: 0 },
    { limit: 0.1 },
    { limit: Number.MAX_SAFE_INTEGER + 1 },
    { expires: now },
    { expires: now + 365 * 86400000 + 1 },
  ]) {
    expect(() => grant(p, bad)).toThrow('INVALID_INPUT')
  }
  grant(p)
  expect(() => grant(p, { revision: 4 })).toThrow('STALE_VERSION')
  grant(p, { uid: other.id })
  expect(current(p).authorities).toHaveLength(2)
  expect(current(p, author).authorities).toEqual([])
  expect(current(p, reviewer).authorities).toEqual([
    { uid: reviewer.id, role: 'write', limit: 100, expires: end },
  ])
  expect(() => setAmount(db, author, { ...ref(id), amount: 100 })).toThrow(
    'FORBIDDEN',
  )
  for (const bad of [0, 0.1, -1, Number.MAX_SAFE_INTEGER + 1])
    expect(() => amount(id, bad)).toThrow('INVALID_INPUT')
  const stale = ref(id)
  expect(() => assign(id)).toThrow('FORBIDDEN')
  amount(id, 101)
  expect(() => assign(id)).toThrow('FORBIDDEN')
  expect(() => setAmount(db, owner, { ...stale, amount: 1 })).toThrow(
    'STALE_VERSION',
  )
  expect(() =>
    setAmount(db, owner, { ...ref(id), version: 2, amount: 1 }),
  ).toThrow('STALE_VERSION')
  amount(id)
  assign(id)
  expect(() => amount(id)).toThrow('INVALID_STATE')
  expect(
    item(id)
      .history.filter((e) => e.action === 'setAmount')
      .map((e) => e.note),
  ).toEqual(['101', '100'])
  expect(activity(db, author).some((e) => e.action === 'setAmount')).toBe(false)
  for (const action of ['verify', 'changes', 'decline', 'grant'])
    expect(() =>
      work(db, owner, action, { ...ref(id), note: 'Return' }),
    ).toThrow('FORBIDDEN')
  work(db, reviewer, 'changes', { ...ref(id), note: 'Review' })
  work(db, author, 'revise', { ...ref(id), ...sample, source: 'Demo' })
  expect(item(id)).not.toHaveProperty('amount')
  expect(() => assign(id)).toThrow('FORBIDDEN')
})

it('enforces complete slot coverage and atomically rejects a plan with a wrong work role', () => {
  const p = project(),
    a = create(p),
    b = create(p, 'Second', 'test')
  amount(a)
  amount(b)
  grant(p, { expires: end - 1 })
  assign(a)
  expect(() => booked(a)).toThrow('FORBIDDEN')
  grant(p)
  expect(item(a).assignedReviewer).toBeUndefined()
  grant(p, { uid: other.id })
  expect(() =>
    planReviews(db, owner, {
      action: 'planReviews',
      entries: [ref(a), { ...ref(b), reviewer: other.id }],
    }),
  ).toThrow('FORBIDDEN')
  expect(reservations(db, owner)).toEqual([])
  expect(item(a).assignedReviewer).toBeUndefined()
  assign(a)
  booked(a)
  expect(assignedSlots(db, reviewer, snapshot(db, reviewer).items)).toEqual([
    { item: a, start },
  ])
  grant(p, { role: 'test' })
  expect(reservations(db, owner)).toHaveLength(1)
  grant(p, { limit: 0, expires: 0 })
  expect(reservations(db, owner)).toEqual([])
  expect(db.prepare('SELECT item FROM review_slots').get()).toBeUndefined()
  expect(item(a).assignedReviewer).toBeUndefined()
  grant(p)
  expect(snapshot(db, reviewer).items).toEqual([])
})

it('hides expired history, activity and retries, never resurrects a renewed assignment and preserves earlier decisions', () => {
  const p = project(),
    id = create(p)
  grant(p)
  amount(id)
  assign(id)
  const decision = { ...ref(id), requestId: 'verify-1' }
  work(db, reviewer, 'verify', decision)
  expect(activity(db, reviewer)).toHaveLength(1)
  work(db, reviewer, 'grant', ref(id))
  vi.spyOn(Date, 'now').mockReturnValue(end)
  expect(snapshot(db, reviewer).items).toEqual([])
  expect(activity(db, reviewer)).toEqual([])
  expect(() => work(db, reviewer, 'verify', decision)).toThrow('NOT_FOUND')
  expect(() =>
    work(db, reviewer, 'changes', { ...ref(id), note: 'return' }),
  ).toThrow('NOT_FOUND')
  grant(p, { expires: end + 3600000 })
  expect(snapshot(db, reviewer).items).toEqual([])
  expect(item(id)).toMatchObject({ state: 'verified', granted: true })
  work(db, owner, 'revoke', ref(id))
  expect(item(id).granted).toBe(false)
})

it('drops grants on project demotion and workspace removal, and preserves independent revocation rules', () => {
  const p = project(),
    id = create(p, 'own', 'write', owner)
  grant(p)
  amount(id)
  assign(id)
  work(db, reviewer, 'verify', ref(id))
  work(db, reviewer, 'grant', ref(id))
  expect(() => work(db, owner, 'revoke', ref(id))).toThrow('SELF_REVIEW')
  work(db, reviewer, 'revoke', ref(id))
  for (const role of ['member', 'reviewer'])
    mutateProject(db, owner, {
      action: 'setProjectRole',
      uid: reviewer.id,
      projectId: p,
      revision: current(p).revision,
      role,
    })
  expect(current(p).authorities).toEqual([])
  expect(() => assign(id)).toThrow('FORBIDDEN')
  grant(p)
  assign(id)
  removeFromProjects(db, owner, reviewer.id)
  expect(current(p).authorities).toEqual([])
  expect(item(id).assignedReviewer).toBeUndefined()
  expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([])
})

it('records grant terms and amount changes in the owner audit log', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'curnul-authority-'))
  try {
    const registered = await execute(
      {
        action: 'register',
        organization: 'Sample',
        name: 'Synthetic owner',
        password: randomUUID(),
      },
      '',
      dir,
    )
    if (!registered.body.ok || !registered.body.workspace)
      throw Error('register')
    const { actor, sessionTag } = registered.body.workspace
    const call = async (action: string, args: object = {}) => {
      const { body } = await execute(
        { action, ...args, actorId: actor.id, sessionTag },
        registered.cookie,
        dir,
      )
      if (!body.ok || !body.workspace) throw Error('call failed')
      return { ...body, workspace: body.workspace }
    }
    const invite = (await call('invite', { role: 'reviewer' })).invite
    const joined = await execute(
      {
        action: 'join',
        invite,
        name: 'Sample reviewer',
        password: randomUUID(),
      },
      '',
      dir,
    )
    if (!joined.body.ok || !joined.body.workspace) throw Error('join')
    const uid = joined.body.workspace.actor.id
    const projectId = (
      await call('createProject', { name: 'Demo', controlled: true })
    ).workspace.projects[0].id
    await call('setProjectMember', {
      projectId,
      uid,
      enabled: true,
      revision: 1,
    })
    const terms = {
      projectId,
      uid,
      revision: 2,
      limit: 100,
      role: 'write',
      expires: end,
    }
    const result = await call('setAuthority', terms)
    expect(JSON.parse(result.workspace.audit[0].target)).toEqual(terms)
    const id = (await call('create', { projectId, ...sample, source: 'Demo' }))
      .workspace.items[0].id
    const value = { id, version: 1, revision: 1, amount: 100 }
    const changed = await call('setAmount', value)
    expect(JSON.parse(changed.workspace.audit[0].target)).toEqual(value)
    await call('assignReviewer', { id, reviewer: uid, version: 1, revision: 2 })
    const removed = await call('setRole', { id: uid, role: 'member' })
    expect(removed.workspace.projects[0].authorities).toEqual([])
    expect(removed.workspace.items[0].assignedReviewer).toBeUndefined()
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}, 15000)
