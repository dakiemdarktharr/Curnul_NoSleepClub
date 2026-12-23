import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  cancelReservations,
  reservations,
  reserve,
} from '../server/reservations'
import { assignReviewer } from '../server/scope'
import { initWork, work } from '../server/work'
import type { Actor } from '../shared/work'

const owner: Actor = { id: 'o', name: 'Owner', role: 'owner' }
const author: Actor = { id: 'a', name: 'An', role: 'member' }
const first: Actor = { id: 'b', name: 'Bình', role: 'reviewer' }
const second: Actor = { id: 'c', name: 'Chi', role: 'reviewer' }
const viewer: Actor = { id: 'v', name: 'Viewer', role: 'viewer' }
const now = Date.UTC(2026, 11, 24, 8)
const halfHour = 1_800_000
const start = now + halfHour
const evidence = {
  title: 'Sample',
  source: 'OUT-01',
  evidence: 'Synthetic',
  role: 'write',
}
let db: DatabaseSync
let id: string
let other: string

function request(fields: Record<string, unknown> = {}) {
  return {
    action: 'reserve',
    id,
    reviewer: first.id,
    start,
    version: 1,
    revision: 2,
    ...fields,
  }
}
function book(fields: Record<string, unknown> = {}) {
  reserve(db, owner, request(fields))
}
const list = () => reservations(db, owner)

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(now)
  db = new DatabaseSync(':memory:')
  db.exec(`PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF;
    CREATE TABLE accounts(id TEXT PRIMARY KEY, name TEXT, role TEXT, enabled INTEGER DEFAULT 1);
    BEGIN IMMEDIATE`)
  initWork(db)
  for (const actor of [owner, author, first, second, viewer]) {
    db.prepare('INSERT INTO accounts(id,name,role) VALUES(?,?,?)').run(
      actor.id,
      actor.name,
      actor.role,
    )
  }
  id = work(db, author, 'create', evidence).id
  other = work(db, author, 'create', { ...evidence, source: 'OUT-02' }).id
  for (const item of [id, other])
    assignReviewer(db, owner, request({ id: item, revision: 1 }))
})

afterEach(() => {
  db.close()
  vi.restoreAllMocks()
})

describe('K05 reviewer reservations', () => {
  it('accepts retries and adjacent slots but rejects either overlap', () => {
    expect(list()).toEqual([])
    book()
    book()
    const booking = list()[0].booking
    expect(list()).toEqual([{ booking, item: id, reviewer: first.id, start }])
    expect(() => book({ id: other })).toThrow('CONFLICT')
    expect(() => book({ reviewer: second.id })).toThrow('FORBIDDEN')
    expect(() => book({ start: start + halfHour })).toThrow('CONFLICT')
    book({ id: other, start: start + halfHour })
    expect(list()).toHaveLength(2)
    book({ action: 'release', booking })
    book({ action: 'release', booking })
    book()
    expect(() => book({ action: 'release', booking })).toThrow('STALE_VERSION')
    book({ action: 'release', booking: list()[0].booking })
    assignReviewer(db, owner, request({ reviewer: second.id }))
    book({ reviewer: second.id, revision: 3 })
    expect(list()).toMatchObject([
      { item: id, reviewer: second.id, start },
      { item: other, reviewer: first.id, start: start + halfHour },
    ])
  })

  it('checks the current owner and reviewer records and hides slots from other roles', () => {
    book()
    for (const user of [
      first,
      author,
      viewer,
      { ...author, role: 'owner' as const },
    ]) {
      expect(reservations(db, user)).toEqual([])
      expect(() => reserve(db, user, request({ action: 'release' }))).toThrow(
        'FORBIDDEN',
      )
    }
    for (const reviewer of [owner.id, viewer.id, 'unknown']) {
      expect(() => book({ reviewer })).toThrow('FORBIDDEN')
    }
    const own = work(db, first, 'create', evidence)
    expect(() => book({ id: own.id })).toThrow('SELF_REVIEW')
    db.exec("UPDATE accounts SET enabled=0 WHERE role='owner'")
    expect(() => book()).toThrow('FORBIDDEN')
    expect(list()).toEqual([])
  })

  it.each(["role='member'", 'enabled=0'])(
    'invalidates on account change %s without resurrection',
    (change) => {
      book()
      db.exec(`UPDATE accounts SET ${change} WHERE id='b'`)
      expect(list()).toEqual([])
      expect(() => book()).toThrow('FORBIDDEN')
      cancelReservations(db, first.id)
      db.exec("UPDATE accounts SET role='reviewer', enabled=1 WHERE id='b'")
      expect(list()).toEqual([])
      book({ id: other })
    },
  )

  it('invalidates a booking on a new work version and detects stale input', () => {
    book()
    work(db, author, 'revise', { id, version: 1, revision: 2, ...evidence })
    expect(list()).toEqual([])
    expect(() => book({ revision: 2 })).toThrow('STALE_VERSION')
    expect(() => book({ version: 2 })).toThrow('STALE_VERSION')
    expect(() => book({ version: 2, revision: 3 })).toThrow('FORBIDDEN')
    assignReviewer(db, owner, request({ version: 2, revision: 3 }))
    book({ version: 2, revision: 4 })
    expect(() => book({ action: 'release' })).toThrow('STALE_VERSION')
    expect(list()).toHaveLength(1)
  })

  it('drops a booking on a decision with unchanged document version', () => {
    book()
    work(db, first, 'verify', { id, version: 1, revision: 2 })
    expect(list()).toEqual([])
    expect(() => book()).toThrow('STALE_VERSION')
    expect(() => book({ revision: 3 })).toThrow('INVALID_STATE')
    book({ id: other })
    expect(list()[0].item).toBe(other)
  })

  it('enforces UTC boundaries, end expiry and release while in progress', () => {
    const last = now + 14 * 86_400_000
    for (const invalid of [
      now,
      now - halfHour,
      start + 1,
      last + halfHour,
      String(start),
      NaN,
      null,
    ]) {
      expect(() => book({ start: invalid })).toThrow('INVALID_INPUT')
    }
    book({ id: other, start: last })
    book()
    vi.mocked(Date.now).mockReturnValue(start + 1)
    expect(list()).toHaveLength(2)
    book({ action: 'release', booking: list()[0].booking })
    expect(list()).toHaveLength(1)
    vi.mocked(Date.now).mockReturnValue(last + halfHour)
    expect(list()).toEqual([])
  })

  it('rolls back bookings with the caller transaction', () => {
    db.exec('SAVEPOINT attempt')
    book()
    expect(list()).toHaveLength(1)
    db.exec('ROLLBACK TO attempt')
    expect(list()).toEqual([])
  })
})
