import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mutateProject, projects } from '../server/projects'
import { requireAuthority } from '../server/authority'
import type { Actor } from '../shared/work'

const owner: Actor = { id: 'o', name: 'Owner', role: 'owner' }
const now = Date.UTC(2027, 0, 1)
const hour = 3600000
let db: DatabaseSync
let projectId: string

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(now)
  db = new DatabaseSync(':memory:')
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE accounts(id TEXT PRIMARY KEY,role TEXT,enabled INTEGER);
    INSERT INTO accounts VALUES('o','owner',1),('r','reviewer',1);`)
  projectId = mutateProject(db, owner, {
    action: 'createProject',
    name: 'Synthetic',
    controlled: true,
  })
  mutateProject(db, owner, {
    action: 'setProjectMember',
    projectId,
    uid: 'r',
    enabled: true,
    revision: 1,
  })
})

afterEach(() => {
  db.close()
  vi.restoreAllMocks()
})

function setGrant(fields: object) {
  return mutateProject(db, owner, {
    action: 'setAuthority',
    projectId,
    uid: 'r',
    role: 'write',
    limit: 100,
    expires: now + 24 * hour,
    revision: projects(db, owner)[0].revision,
    ...fields,
  })
}

function check() {
  requireAuthority(db, 'r', { projectId, amount: 100, role: 'write' })
}

it('K01 validates the age range and recheck flag without mutating existing grants', () => {
  setGrant({ maxAgeHours: 8760 })
  const before = projects(db, owner)
  expect(before[0].authorities?.[0]).toMatchObject({
    checkedAt: now,
    maxAgeHours: 8760,
  })
  for (const maxAgeHours of [0, -1, 1.5, 8761, '2', null, true, NaN, Infinity])
    expect(() => setGrant({ maxAgeHours })).toThrow('INVALID_INPUT')
  for (const recheck of ['true', 1, null])
    expect(() => setGrant({ recheck })).toThrow('INVALID_INPUT')
  expect(projects(db, owner)).toEqual(before)
})

it('K01 preserves the age on edit and only refreshes identical terms on an explicit recheck', () => {
  setGrant({ maxAgeHours: 1, checkedAt: now + hour })
  const stored = () =>
    db.prepare('SELECT checked_at,max_age_hours FROM project_authorities').get()
  expect(stored()).toEqual({ checked_at: now, max_age_hours: 1 })
  vi.mocked(Date.now).mockReturnValue(now + 1)
  setGrant({ limit: 101 })
  expect(stored()).toEqual({ checked_at: now + 1, max_age_hours: 1 })
  vi.mocked(Date.now).mockReturnValue(now + hour + 1)
  setGrant({ limit: 101, recheck: false, checkedAt: Date.now() })
  expect(() => check()).toThrow('FORBIDDEN')
  setGrant({ limit: 101, recheck: true, checkedAt: now })
  expect(stored()).toEqual({ checked_at: now + hour + 1, max_age_hours: 1 })
  check()
  setGrant({ limit: 101, maxAgeHours: 2 })
  expect(stored()).toEqual({ checked_at: now + hour + 1, max_age_hours: 2 })
})

it('K01 refuses incomplete, invalid and future checks even when the grant covers the amount', () => {
  setGrant({ maxAgeHours: 1 })
  check()
  const update = db.prepare(
    'UPDATE project_authorities SET checked_at=?, max_age_hours=?',
  )
  for (const [at, hours] of [
    [null, 1],
    [now, null],
    [now + 1, 1],
    [now, 0],
    [now, 8761],
  ]) {
    update.run(at, hours)
    expect(() => check()).toThrow('FORBIDDEN')
  }
})
