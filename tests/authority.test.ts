import { memberGuard } from './memberGuard'
import { DatabaseSync } from 'node:sqlite'
import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import type { Actor } from '../shared/work'
import { mutateProject, projects, removeFromProjects } from '../server/projects'
import { projectSopQueue } from '../server/authority'
import { initWork, work, snapshot } from '../server/work'
import { assignReviewer, setAmount, setDependency } from '../server/scope'
import { availability, setAvailability } from '../server/availability'
import { dependencyView } from '../server/dependencies'
import {
  reserve,
  reservations,
  assignedSlots,
  declinedSlots,
  replySlot,
} from '../server/reservations'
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
    {
      uid: reviewer.id,
      role: 'write',
      limit: 100,
      expires: end,
      checkedAt: now,
      maxAgeHours: 720,
    },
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

it('K01 blocks decisions, retries and activity at the freshness deadline even with unexpired terms', () => {
  const p = project()
  grant(p, { expires: end + 3600000, maxAgeHours: 1 })
  const pending = create(p),
    decided = create(p, 'Decided'),
    unassigned = create(p, 'Unassigned')
  for (const id of [pending, decided, unassigned]) amount(id)
  assign(pending)
  assign(decided)
  booked(pending)
  vi.mocked(Date.now).mockReturnValue(end - 1)
  expect(reservations(db, owner)).toHaveLength(1)
  const decision = { ...ref(decided), requestId: 'verify-fresh' }
  work(db, reviewer, 'verify', decision)
  expect(activity(db, reviewer)).toHaveLength(1)
  const before = snapshot(db, owner).items
  vi.mocked(Date.now).mockReturnValue(end)
  expect(snapshot(db, reviewer).items).toEqual([])
  expect(activity(db, reviewer)).toEqual([])
  expect(() => assign(unassigned)).toThrow('FORBIDDEN')
  for (const action of ['verify', 'changes', 'decline'])
    expect(() =>
      work(db, reviewer, action, { ...ref(pending), note: 'Review' }),
    ).toThrow('NOT_FOUND')
  expect(() => work(db, reviewer, 'verify', decision)).toThrow('NOT_FOUND')
  expect(() => work(db, reviewer, 'grant', ref(decided))).toThrow('NOT_FOUND')
  expect(snapshot(db, owner).items).toEqual(before)
  grant(p, { expires: end + 3600000, recheck: true })
  expect(item(decided).state).toBe('verified')
  expect(snapshot(db, reviewer).items).toEqual([])
  assign(pending)
  expect(snapshot(db, reviewer).items.map((i) => i.id)).toEqual([pending])
})

it('K01 rejects a slot one millisecond beyond freshness and rolls back the whole plan', () => {
  const p = project(),
    first = create(p),
    second = create(p, 'Second')
  const terms = { expires: end + 3600000, maxAgeHours: 1 }
  vi.mocked(Date.now).mockReturnValue(now - 1)
  grant(p, terms)
  vi.mocked(Date.now).mockReturnValue(now)
  grant(p, { ...terms, uid: other.id })
  amount(first)
  amount(second)
  const entries = [{ ...ref(first), reviewer: other.id }, ref(second)]
  expect(() =>
    planReviews(db, owner, { action: 'planReviews', entries }),
  ).toThrow('FORBIDDEN')
  expect(reservations(db, owner)).toEqual([])
  expect(item(first).assignedReviewer).toBeUndefined()
  assign(second)
  expect(() => booked(second)).toThrow('FORBIDDEN')
  grant(p, { ...terms, recheck: true })
  assign(second)
  booked(second)
  const visible = snapshot(db, reviewer).items
  expect(assignedSlots(db, reviewer, visible)).toEqual([
    { item: second, start },
  ])
  db.prepare('UPDATE project_authorities SET checked_at=? WHERE uid=?').run(
    now - 1,
    reviewer.id,
  )
  expect(snapshot(db, reviewer).items).toEqual(visible)
  expect(assignedSlots(db, reviewer, visible)).toEqual([])
  expect(reservations(db, owner)).toEqual([])
  db.prepare('UPDATE project_authorities SET checked_at=? WHERE uid=?').run(
    now + 1,
    reviewer.id,
  )
  expect(snapshot(db, reviewer).items).toEqual([])
  expect(reservations(db, owner)).toEqual([])
  expect(() => booked(second)).toThrow('FORBIDDEN')
})

it('K01 rechecks only the selected role and leaves unrelated assignments and slots untouched', () => {
  const p = project(),
    affected = create(p),
    unaffected = create(p, 'Test', 'test')
  const terms = { expires: end + 3600000, maxAgeHours: 2 }
  grant(p, terms)
  grant(p, { ...terms, role: 'test' })
  for (const id of [affected, unaffected]) {
    amount(id)
    assign(id)
  }
  booked(affected)
  reserve(db, owner, { ...ref(unaffected), start: end, action: 'reserve' })
  const before = reservations(db, owner),
    untouched = item(unaffected)
  const revision = current(p).revision
  vi.mocked(Date.now).mockReturnValue(now + 1)
  grant(p, terms)
  expect(current(p).revision).toBe(revision)
  expect(reservations(db, owner)).toEqual(before)
  grant(p, { ...terms, recheck: true })
  expect(current(p).revision).toBe(revision + 1)
  expect(item(affected).assignedReviewer).toBeUndefined()
  expect(item(unaffected)).toEqual(untouched)
  expect(reservations(db, owner)).toEqual(
    before.filter((s) => s.item === unaffected),
  )
  expect(snapshot(db, reviewer).items.map((i) => i.id)).toEqual([unaffected])
  expect(() => grant(p, { ...terms, recheck: true, revision })).toThrow(
    'STALE_VERSION',
  )
})

it('K01 fails closed for a legacy database until each grant is checked, without restoring old bookings', () => {
  const p = project(),
    id = create(p)
  grant(p)
  grant(p, { uid: other.id })
  amount(id)
  assign(id)
  booked(id)
  db.exec(
    'ALTER TABLE project_authorities DROP COLUMN checked_at; ALTER TABLE project_authorities DROP COLUMN max_age_hours',
  )
  db.exec('PRAGMA query_only=ON')
  try {
    expect(current(p, reviewer).authorities).toEqual([
      { uid: reviewer.id, role: 'write', limit: 100, expires: end },
    ])
    expect(snapshot(db, reviewer).items).toEqual([])
    expect(reservations(db, owner)).toEqual([])
  } finally {
    db.exec('PRAGMA query_only=OFF')
  }
  expect(() => work(db, reviewer, 'verify', ref(id))).toThrow('NOT_FOUND')
  grant(p, { recheck: true })
  expect(current(p, reviewer).authorities?.[0]).toMatchObject({
    checkedAt: now,
    maxAgeHours: 720,
  })
  expect(current(p, other).authorities?.[0]).not.toHaveProperty('checkedAt')
  expect(item(id).assignedReviewer).toBeUndefined()
  expect(reservations(db, owner)).toEqual([])
  expect(() =>
    assignReviewer(db, owner, { ...ref(id), reviewer: other.id }),
  ).toThrow('FORBIDDEN')
  assign(id)
  expect(snapshot(db, reviewer).items).toHaveLength(1)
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

function projected(actor = owner, suspendedReviewerIds: string[] = []) {
  const items = snapshot(db, actor).items
  const data: Parameters<typeof projectSopQueue>[1] = {
    actor,
    suspendedReviewerIds,
    members: db
      .prepare('SELECT id, name, role FROM accounts WHERE enabled=1')
      .all() as unknown as Actor[],
    projects: projects(db, actor),
    items,
    slots: reservations(db, actor),
    availability: availability(db, actor),
    declinedSlots: declinedSlots(db, actor, items, suspendedReviewerIds),
    ...dependencyView(db, actor, items),
  }
  projectSopQueue(db, data)
  return (id: string) => data.projects.find((p) => p.id === id)!
}

function schedule(
  single: number | null = null,
  pair: number | null = null,
  unknown = 0,
) {
  return { single, pair, unknown, blocked: false, primaryUnknown: false }
}

it('limits each owner SOP queue to its own pending rows and keeps missing amounts distinct from no eligible reviewer', () => {
  const p = project()
  const secondary = project('Second')
  const ordinary = project('Standard', false)
  const missing = create(p)
  const above = create(p, 'Above')
  const wrong = create(p, 'Wrong role', 'detect')
  const elsewhere = create(secondary)
  create(ordinary)
  create('')
  grant(p)
  amount(above, 101)
  amount(wrong)
  amount(elsewhere)
  for (const action of ['verify', 'decline', 'changes'] as const) {
    const id = create(p, action)
    amount(id)
    assign(id)
    work(db, reviewer, action, { ...ref(id), note: 'Sample' })
  }
  const view = projected()
  expect(view(p).sopQueue).toHaveLength(3)
  expect(view(p).sopQueue).toEqual(
    expect.arrayContaining([
      { id: missing, amount: null, eligible: null },
      { id: above, amount: 101, eligible: 0, schedule: schedule() },
      { id: wrong, amount: 100, eligible: 0, schedule: schedule() },
    ]),
  )
  expect(view(secondary).sopQueue).toEqual([
    { id: elsewhere, amount: 100, eligible: 0, schedule: schedule() },
  ])
  expect(view(ordinary)).not.toHaveProperty('sopQueue')
  for (const actor of [author, reviewer, other])
    expect(projected(actor)(p)).not.toHaveProperty('sopQueue')
})

it('counts independent current reviewers without reserving a slot or changing assignments', () => {
  const p = project()
  const id = create(p)
  const self = create(p, 'Reviewer authored', 'write', reviewer)
  amount(id)
  amount(self)
  grant(p, { expires: end - 1 })
  grant(p, { uid: other.id, expires: end + 60000, maxAgeHours: 1 })
  assign(id)
  const row = (target: string, suspended: string[] = []) =>
    projected(owner, suspended)(p).sopQueue!.find((r) => r.id === target)
  expect(row(id)).toEqual({
    id,
    amount: 100,
    eligible: 2,
    schedule: { ...schedule(null, null, 2), primaryUnknown: true },
  })
  expect(row(self)).toEqual({
    id: self,
    amount: 100,
    eligible: 1,
    schedule: schedule(null, null, 1),
  })
  expect(row(id, [other.id])?.eligible).toBe(1)
  expect(row(self, [other.id])?.eligible).toBe(0)
  expect(item(id).assignedReviewer).toBe(reviewer.id)
  expect(reservations(db, owner)).toEqual([])
  work(db, reviewer, 'decline', ref(id))
  work(db, author, 'appeal', { ...ref(id), reason: 'procedure' })
  expect(row(id)?.eligible).toBe(1)
  expect(row(id, [other.id])?.eligible).toBe(0)
  const plain = create(p, 'Freshness')
  amount(plain)
  vi.mocked(Date.now).mockReturnValue(end - 2)
  expect(row(plain)?.eligible).toBe(2)
  vi.mocked(Date.now).mockReturnValue(end - 1)
  expect(row(plain)?.eligible).toBe(1)
  vi.mocked(Date.now).mockReturnValue(end)
  expect(row(plain)?.eligible).toBe(0)
})

it('ignores retained grants after loss of reviewer or contributor access', () => {
  const p = project()
  const id = create(p)
  amount(id)
  grant(p)
  grant(p, { uid: other.id })
  const eligible = () => projected()(p).sopQueue![0].eligible
  expect(eligible()).toBe(2)
  // A dependency reopening retains the independent appeal restriction.
  db.prepare(
    "UPDATE work_items SET data=json_set(data,'$.appealExcluded',?) WHERE id=?",
  ).run(reviewer.id, id)
  expect(eligible()).toBe(1)
  db.prepare(
    "UPDATE work_items SET data=json_remove(data,'$.appealExcluded') WHERE id=?",
  ).run(id)
  // Legacy rows can outlive the role that authorized them.
  db.prepare('UPDATE accounts SET enabled=0 WHERE id=?').run(reviewer.id)
  expect(eligible()).toBe(1)
  const localRole = db.prepare(
    'UPDATE project_members SET role=? WHERE project_id=? AND uid=?',
  )
  localRole.run('member', p, other.id)
  expect(eligible()).toBe(0)
  localRole.run('reviewer', p, other.id)
  expect(eligible()).toBe(1)
  localRole.run('viewer', p, author.id)
  expect(eligible()).toBe(0)
})

function declare(actor: Actor, starts: number[] | 'manual', revision = 0) {
  setAvailability(db, actor, {
    action: 'setAvailability',
    revision,
    ...(starts === 'manual' ? { manual: true } : { starts }),
  })
}

function scheduling() {
  const p = project()
  const id = create(p)
  amount(id)
  const expires = now + 3 * 86400000
  for (const uid of [reviewer.id, other.id]) grant(p, { uid, expires })
  const read = () => projected()(p).sopQueue!.find((r) => r.id === id)!.schedule
  return { p, id, read }
}

it('finds the first individual and shared half-hour, distinguishing paused, manual and stale declarations', () => {
  const { p, id, read } = scheduling()
  const late = end + 1800000
  expect(read()).toEqual(schedule(null, null, 2))
  declare(reviewer, [late, end])
  expect(read()).toEqual(schedule(end, null, 1))
  declare(other, [start])
  expect(read()).toEqual(schedule(start))
  declare(other, [late, start], 1)
  expect(read()).toEqual(schedule(start, late))
  expect(projected()(p).sopRefreshAt).toBe(start)
  assign(id)
  expect(read()).toEqual(schedule(end, late))
  declare(reviewer, [], 1)
  expect(read()).toEqual(schedule())
  declare(reviewer, 'manual', 2)
  expect(read()).toEqual({ ...schedule(null, null, 1), primaryUnknown: true })
  const day = 86400000
  const tomorrow = start + day
  declare(reviewer, [tomorrow], 3)
  declare(other, [tomorrow], 2)
  expect(projected()(p).sopRefreshAt).toBe(now + day)
  vi.mocked(Date.now).mockReturnValue(now + day - 1)
  expect(read()).toEqual(schedule(tomorrow, tomorrow))
  vi.mocked(Date.now).mockReturnValue(now + day)
  expect(read()).toEqual({ ...schedule(null, null, 2), primaryUnknown: true })
})

it('requires authority and freshness through the entire shared slot and ignores blocked opportunities', () => {
  const { p, id, read } = scheduling()
  const requires = create(p, 'Prerequisite')
  const edge = (enabled: boolean) =>
    setDependency(db, owner, {
      id,
      version: 1,
      revision: ref(id).revision,
      requires,
      enabled,
    })
  declare(reviewer, [start, end])
  grant(p, { expires: end })
  grant(p, { uid: other.id, expires: end - 1 })
  edge(true)
  expect(read()).toEqual({ ...schedule(null, null, 1), blocked: true })
  declare(other, [start, end])
  expect(read()).toEqual({ ...schedule(), blocked: true })
  edge(false)
  expect(read()).toEqual(schedule(start))
  grant(p, { uid: other.id, expires: end + 3600000, maxAgeHours: 1 })
  expect(read()).toEqual(schedule(start, start))
  vi.mocked(Date.now).mockReturnValue(start)
  // The second slot starts at the authority deadline and cannot be used.
  expect(read()).toEqual(schedule())
  expect(projected()(p).sopQueue!.find((r) => r.id === id)?.eligible).toBe(2)
})

it('excludes busy reviewers across projects, pins a hold to its declared time and honors declines', () => {
  const { id, read } = scheduling()
  const busy = create(project('Elsewhere', false))
  const late = end + 1800000
  for (const actor of [reviewer, other]) declare(actor, [start, end, late])
  assign(busy)
  booked(busy)
  expect(read()).toEqual(schedule(start, end))
  assign(id)
  expect(read()).toEqual(schedule(end, end))
  reserve(db, owner, { ...ref(id), action: 'reserve', start: late })
  expect(read()).toEqual(schedule(late, late))
  declare(reviewer, [end], 1)
  expect(read()).toEqual(schedule())
  const hold = reservations(db, owner).find((slot) => slot.item === id)!
  expect(hold.start).toBe(late)
  declare(reviewer, [start, end, late], 2)
  replySlot(db, reviewer, {
    action: 'replySlot',
    id,
    booking: hold.booking,
    expected: 'pending',
    response: 'declined',
  })
  declare(reviewer, [late], 3)
  expect(read()).toEqual(schedule())
  declare(reviewer, [end, late], 4)
  expect(read()).toEqual(schedule(end, end))
})

it('does not substitute two alternatives for a required primary reviewer', () => {
  const p = project()
  const id = create(p, 'Owner authored', 'write', owner)
  amount(id)
  mutateProject(db, owner, {
    action: 'setProjectRole',
    projectId: p,
    revision: current(p).revision,
    uid: author.id,
    role: 'reviewer',
  })
  for (const actor of [reviewer, author, other]) {
    grant(p, { uid: actor.id, expires: end + 1800000 })
    declare(actor, actor === reviewer ? [end] : [start, end])
  }
  const read = (suspended: string[] = []) =>
    projected(owner, suspended)(p).sopQueue![0].schedule
  expect(read()).toEqual(schedule(start, start))
  assign(id)
  expect(read()).toEqual(schedule(end, end))
  expect(read([reviewer.id])).toEqual({ ...schedule(), primaryUnknown: true })
  declare(reviewer, [], 1)
  expect(read()).toEqual(schedule())
})

it('keeps an ongoing hold unavailable until its half-hour ends', () => {
  const { p, id, read } = scheduling()
  for (const actor of [reviewer, other]) declare(actor, [start, end + 1800000])
  assign(id)
  booked(id)
  expect(read()).toEqual(schedule(start, start))
  vi.mocked(Date.now).mockReturnValue(start)
  expect(read()).toEqual(schedule())
  expect(projected()(p).sopRefreshAt).toBe(end)
  vi.mocked(Date.now).mockReturnValue(end)
  expect(read()).toEqual(schedule(end + 1800000, end + 1800000))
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
    const created = await call('createProject', {
      name: 'Demo',
      controlled: true,
    })
    const projectId = created.workspace.projects[0].id
    expect(created.workspace.projects[0].sopQueue).toEqual([])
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
    expect(JSON.parse(result.workspace.audit[0].target)).toEqual({
      ...terms,
      checkedAt: now,
      maxAgeHours: 720,
    })
    vi.mocked(Date.now).mockReturnValue(now + 1)
    const recheck = { ...terms, revision: 3, recheck: true }
    const refreshed = await call('setAuthority', recheck)
    expect(JSON.parse(refreshed.workspace.audit[0].target)).toEqual({
      ...recheck,
      checkedAt: now + 1,
      maxAgeHours: 720,
    })
    const pending = await call('create', {
      projectId,
      ...sample,
      source: 'Demo',
    })
    const id = pending.workspace.items[0].id
    expect(pending.workspace.projects[0].sopQueue).toEqual([
      { id, amount: null, eligible: null },
    ])
    const value = { id, version: 1, revision: 1, amount: 100 }
    const changed = await call('setAmount', value)
    expect(JSON.parse(changed.workspace.audit[0].target)).toEqual(value)
    const queue = [
      { id, amount: 100, eligible: 1, schedule: schedule(null, null, 1) },
    ]
    expect(changed.workspace.projects[0].sopQueue).toEqual(queue)
    const assigned = await call('assignReviewer', {
      id,
      reviewer: uid,
      version: 1,
      revision: 2,
    })
    expect(assigned.workspace.projects[0].sopQueue).toEqual([
      { ...queue[0], schedule: { ...queue[0].schedule, primaryUnknown: true } },
    ])
    const { body } = await execute({ action: 'state' }, joined.cookie, dir)
    if (!body.ok || !body.workspace) throw Error('reviewer state')
    expect(body.workspace.items[0].id).toBe(id)
    expect(body.workspace.projects[0]).not.toHaveProperty('sopQueue')
    expect(body.workspace.projects[0]).not.toHaveProperty('sopRefreshAt')
    expect(JSON.stringify(body)).not.toContain('sopQueue')
    expect(JSON.stringify(assigned.workspace.audit)).not.toContain('sopQueue')
    const removed = await call('setRole', {
      ...memberGuard((await call('state')).workspace, uid),
      role: 'member',
    })
    expect(removed.workspace.projects[0].authorities).toEqual([])
    expect(removed.workspace.projects[0].sopQueue).toEqual([
      { id, amount: 100, eligible: 0, schedule: schedule() },
    ])
    expect(removed.workspace.items[0].assignedReviewer).toBeUndefined()
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}, 15000)
