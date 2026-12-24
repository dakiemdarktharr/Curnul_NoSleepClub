import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { Actor, Item, WorkAction } from '../shared/work'
import { initWork } from '../server/work'
import { reviewReport } from '../server/reviewReport'

const owner: Actor = { id: 'o', name: 'Demo', role: 'owner' }
const empty = {
  opened: 0,
  pending: 0,
  interrupted: 0,
  completed: 0,
  measured: 0,
  medianMs: null,
  p90Ms: null,
}
let db: DatabaseSync
beforeEach(() => {
  db = new DatabaseSync(':memory:')
  db.exec(`CREATE TABLE accounts(id TEXT PRIMARY KEY, role TEXT, enabled INTEGER);
    INSERT INTO accounts VALUES('o','owner',1),('old','owner',0),('r','reviewer',1)`)
  initWork(db)
})
afterEach(() => db.close())
function record(
  id: string,
  state: Item['state'],
  version = 1,
  appealing = false,
  linked = false,
) {
  db.prepare('INSERT INTO work_items(id,data) VALUES(?,?)').run(
    id,
    JSON.stringify({
      id,
      source: id,
      authorId: 'private-user',
      title: 'private-title',
      role: 'approve',
      state,
      version,
      linked,
      ...(appealing
        ? { appeal: { reason: 'role', priorReviewerId: 'private-reviewer' } }
        : {}),
    }),
  )
}
function event(
  id: string,
  action: WorkAction,
  version: number,
  at: number | string,
  role?: string,
) {
  const timestamp = typeof at === 'number' ? new Date(at).toISOString() : at
  db.prepare(
    "INSERT INTO work_history(item,actor,actor_role,event,revision) VALUES(?,'private-user','owner',?,?)",
  ).run(
    id,
    JSON.stringify({ action, version, at: timestamp, note: 'private-note' }),
    role ? JSON.stringify({ version, role }) : null,
  )
}
const report = () => reviewReport(db, owner)

it('reads only for a live owner and returns four dense role buckets without writes', () => {
  db.exec('PRAGMA query_only=ON')
  for (const user of [
    { ...owner, role: 'reviewer' as const },
    { ...owner, id: 'old' },
    { ...owner, id: 'r' },
    { ...owner, id: 'absent' },
  ])
    expect(() => reviewReport(db, user)).toThrow('FORBIDDEN')
  expect(report()).toEqual({
    unknownRole: 0,
    waiting: [],
    byRole: ['detect', 'write', 'test', 'approve'].map((role) => ({
      role,
      appeals: empty,
      corrections: empty,
    })),
  })
})

it('attributes corrections and appeals to historical versions and handles a dual-purpose changes decision', () => {
  record('A', 'changes', 3)
  record('B', 'verified')
  event('A', 'create', 1, 0, 'detect')
  event('B', 'create', 1, 0, 'test')
  event('A', 'changes', 1, 10)
  event('B', 'decline', 1, 50)
  event('A', 'appeal', 1, 30)
  event('B', 'appeal', 1, 60)
  event('A', 'assignReviewer', 1, 40)
  event('A', 'verify', 2, 45)
  event('A', 'changes', 1, 70)
  event('A', 'revise', 2, 100, 'write')
  event('A', 'changes', 2, 130)
  event('A', 'revise', 3, 150, 'approve')
  event('A', 'changes', 3, 175)
  event('B', 'verify', 1, 80)
  const result = report()
  const [detect, write, test, approve] = result.byRole
  expect(detect.appeals).toEqual({
    ...empty,
    opened: 1,
    completed: 1,
    measured: 1,
    medianMs: 40,
    p90Ms: 40,
  })
  expect(detect.corrections).toEqual({
    ...empty,
    opened: 2,
    interrupted: 1,
    completed: 1,
    measured: 1,
    medianMs: 30,
    p90Ms: 30,
  })
  expect(test.appeals).toMatchObject({ opened: 1, completed: 1, medianMs: 20 })
  expect(write.corrections).toMatchObject({
    opened: 1,
    completed: 1,
    medianMs: 20,
  })
  expect(approve.corrections).toEqual({ ...empty, opened: 1, pending: 1 })
  expect(result.waiting).toEqual([])
  expect(result.unknownRole).toBe(0)
  expect(JSON.stringify(result)).not.toContain('private')
})

it('interrupts on revision, source expiration or restore and excludes linked corrections', () => {
  for (const close of ['revise', 'expireEvidence', 'restore'] as const) {
    record(
      close,
      close === 'revise' ? 'pending' : 'expired',
      2,
      false,
      close === 'expireEvidence',
    )
    event(close, 'create', 1, 0, 'detect')
    event(close, 'changes', 1, 10)
    event(close, 'appeal', 1, 20)
    event(close, close, 2, 100, 'test')
  }
  record('correction', 'expired', 2)
  event('correction', 'create', 1, 0, 'write')
  event('correction', 'changes', 1, 100)
  event('correction', 'restore', 2, 500)
  record('linked', 'changes', 1, false, true)
  event('linked', 'create', 1, 0, 'test')
  event('linked', 'changes', 1, 10)
  const [detect, write, test] = report().byRole
  expect(detect.appeals).toEqual({ ...empty, opened: 3, interrupted: 3 })
  expect(detect.corrections).toEqual({ ...empty, opened: 2, interrupted: 2 })
  expect(write.corrections).toEqual({ ...empty, opened: 1, interrupted: 1 })
  expect(test.corrections).toEqual(empty)
  expect(report().waiting).toHaveLength(0)
})

it('retains unmeasured completions, counts real zero, and uses the nearest rank p90', () => {
  for (const [i, elapsed] of [
    1000,
    0,
    2,
    5,
    9,
    1,
    6,
    3,
    7,
    4,
    -1,
    'bad',
    '2026-02-30T00:00:00Z',
  ].entries()) {
    const id = 'item-' + i
    record(id, 'declined')
    event(id, 'create', 1, 0, 'test')
    event(id, 'decline', 1, 0)
    event(id, 'appeal', 1, 0)
    event(id, 'decline', 1, elapsed)
  }
  expect(report().byRole[2].appeals).toEqual({
    ...empty,
    opened: 13,
    completed: 13,
    measured: 10,
    medianMs: 4.5,
    p90Ms: 9,
  })
})

it('shows only currently waiting IDs and never substitutes the latest role or a previous version', () => {
  record('missing', 'pending', 1, true)
  record('invalid', 'pending', 1, true)
  record('older', 'pending', 1, true)
  record('unknown', 'pending', 2, true)
  record('stale', 'verified')
  event('invalid', 'create', 1, 0, 'write')
  event('invalid', 'appeal', 1, 'invalid')
  event('older', 'create', 1, 0, 'write')
  event('older', 'appeal', 1, 0)
  event('unknown', 'create', 1, 0, 'detect')
  event('unknown', 'revise', 2, 5)
  event('unknown', 'changes', 2, 7)
  event('unknown', 'appeal', 2, 10)
  event('stale', 'create', 1, 0, 'unknown')
  event('stale', 'appeal', 1, 10)
  const result = report()
  expect(result.unknownRole).toBe(3)
  expect(result.byRole[1].appeals).toEqual({ ...empty, opened: 2, pending: 2 })
  expect(result.byRole[0].appeals).toEqual(empty)
  expect(result.byRole[3].appeals).toEqual(empty)
  expect(result.waiting).toEqual([
    { id: 'older', since: new Date(0).toISOString() },
    { id: 'unknown', since: new Date(10).toISOString() },
    { id: 'invalid', since: null },
    { id: 'missing', since: null },
  ])
})

it('handles malformed or mismatched revision snapshots without attributing the latest role', () => {
  for (const [id, revision] of [
    ['broken', 'not JSON'],
    ['mismatch', JSON.stringify({ version: 2, role: 'approve' })],
  ]) {
    record(id, 'changes')
    event(id, 'create', 1, 0, 'test')
    event(id, 'changes', 1, 1)
    db.prepare(
      'UPDATE work_history SET revision=? WHERE item=? AND revision IS NOT NULL',
    ).run(revision, id)
  }
  const result = report()
  expect(result.unknownRole).toBe(2)
  for (const group of result.byRole) expect(group.corrections).toEqual(empty)
})
