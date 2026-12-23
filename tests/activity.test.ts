import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { Actor, WorkRole } from '../shared/work'
import { assignReviewer } from '../server/scope'
import { activity } from '../server/activity'
import { inbox, intake } from '../server/intake'
import { nominate, nominations, reconcile } from '../server/nominations'
import { initWork, work } from '../server/work'

const owner: Actor = { id: 'owner', name: 'An', role: 'owner' }
const member: Actor = { id: 'member', name: 'Bình', role: 'member' }
const reviewer: Actor = { id: 'reviewer', name: 'Chi', role: 'reviewer' }
const viewer: Actor = { id: 'viewer', name: 'Duy', role: 'viewer' }
const manual = {
  title: 'Private summary',
  source: 'T-01',
  role: 'test',
  evidence: 'PRIVATE-EVIDENCE',
}
let db: DatabaseSync
beforeEach(() => {
  db = new DatabaseSync(':memory:')
  db.exec(`PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON;
    CREATE TABLE accounts(id TEXT PRIMARY KEY,name TEXT,role TEXT,enabled INTEGER DEFAULT 1);
    CREATE TABLE auth_log(actor TEXT,action TEXT);
    INSERT INTO auth_log VALUES('owner','register');`)
  for (const actor of [owner, member, reviewer, viewer])
    db.prepare('INSERT INTO accounts(id,role,name) VALUES(?,?,?)').run(
      actor.id,
      actor.role,
      actor.name,
    )
  initWork(db)
})
afterEach(() => db.close())
function assign(ref: { id: string; version: number }) {
  const revision = db
    .prepare('SELECT COUNT(*) AS n FROM work_history WHERE item=?')
    .get(ref.id)!.n
  assignReviewer(db, owner, { ...ref, revision, reviewer: reviewer.id })
}
function create() {
  return { ...work(db, member, 'create', manual) }
}
function verify(ref: { id: string; version: number }) {
  assign(ref)
  work(db, reviewer, 'verify', { ...ref })
  work(db, member, 'confirm', { ...ref })
  work(db, owner, 'grant', { ...ref })
}

it('groups by the Vietnam business day across UTC year and midnight boundaries', () => {
  const ref = create()
  assign(ref)
  work(db, reviewer, 'verify', ref)
  const stamp = db.prepare(
    "UPDATE work_history SET event=json_set(event,'$.at',?) WHERE actor=?",
  )
  stamp.run('2026-12-31T16:59:59.999Z', member.id)
  stamp.run('2026-12-31T17:00:00.000Z', reviewer.id)
  expect(
    activity(db, member).map((e) => [e.action, e.day, e.at, e.performed]),
  ).toEqual([
    ['verify', '2027-01-01', '2026-12-31T17:00:00.000Z', false],
    ['create', '2026-12-31', '2026-12-31T16:59:59.999Z', true],
  ])
})

it('counts only current author credit and drops exports, audit events and sensitive fields', () => {
  const ref = create()
  assign(ref)
  work(db, reviewer, 'verify', ref)
  work(db, member, 'confirm', ref)
  expect(activity(db, member).some((e) => e.verified)).toBe(false)
  work(db, owner, 'grant', ref)
  work(db, member, 'export', ref)
  const events = activity(db, member)
  expect(events.map((e) => e.action)).toEqual([
    'grant',
    'confirm',
    'verify',
    'create',
  ])
  expect(events.every((e) => e.verified)).toBe(true)
  expect(JSON.stringify(events)).not.toMatch(/PRIVATE-EVIDENCE|T-01|Bình|Chi/)
  expect(activity(db, owner).map((e) => e.action)).toEqual(['grant'])
  expect(activity(db, reviewer)).toEqual([
    expect.objectContaining({
      action: 'verify',
      performed: true,
      verified: false,
    }),
  ])
  work(db, owner, 'revoke', ref)
  expect(activity(db, member).some((e) => e.verified)).toBe(false)
  const next = work(db, member, 'revise', {
    ...ref,
    ...manual,
    title: 'Corrected title',
  })
  expect(activity(db, reviewer)).toEqual([])
  verify(next)
  const timeline = activity(db, member)
  expect(timeline.filter((e) => e.verified).map((e) => e.action)).toEqual([
    'grant',
    'confirm',
    'verify',
    'revise',
  ])
  expect(timeline.every((e) => e.title === 'Corrected title')).toBe(true)
  work(db, member, 'withdraw', { ...next })
  expect(activity(db, member).every((e) => !e.verified)).toBe(true)
})

it('deduplicates linked roles and manual sources separately without disclosing raw identifiers', () => {
  for (const source of ['ticket', 'sop'])
    intake(db, owner, { action: 'sync', source })
  intake(db, owner, { action: 'link', ticket: 'T-01', sop: 'SOP-01' })
  const [pair] = inbox(db, owner)!.links
  for (const role of ['detect', 'test'] as WorkRole[]) {
    nominate(db, owner, {
      action: 'nominate',
      uid: member.id,
      linkId: pair.linkId,
      role,
      title: 'Reviewed settlement',
    })
    const invitation = nominations(db, member).find((n) => n.role === role)!
    nominate(db, member, { action: 'acceptNomination', id: invitation.id })
    work(db, member, 'create', { ...manual, role })
  }
  const events = activity(db, member)
  const linked = events.filter((e) => e.title === 'Reviewed settlement')
  const typed = events.filter((e) => e.title === manual.title)
  expect(linked).toHaveLength(2)
  expect(typed).toHaveLength(2)
  expect(new Set(events.map((e) => e.outcome)).size).toBe(2)
  expect(linked[0].outcome).toBe(linked[1].outcome)
  expect(typed[0].outcome).toBe(typed[1].outcome)
  expect(JSON.stringify(events)).not.toContain(pair.linkId)
  expect(JSON.stringify(events)).not.toMatch(/SOP-01|T-01|PRIVATE-EVIDENCE/)
  verify({ id: linked[0].itemId, version: 1 })
  intake(db, owner, { action: 'sync', source: 'sop', edition: 2 })
  reconcile(db, owner)
  const expired = activity(db, member).filter(
    (e) => e.title === 'Reviewed settlement',
  )
  expect(expired.every((e) => !e.verified)).toBe(true)
  expect(new Set(expired.map((e) => e.outcome)).size).toBe(1)
})

it('does not count unrelated work or expose another author after demotion', () => {
  const ref = create()
  const own = work(db, reviewer, 'create', {
    ...manual,
    title: 'Own record',
    role: 'write',
  })
  assign(ref)
  work(db, reviewer, 'verify', ref)
  work(db, owner, 'grant', ref)
  work(db, owner, 'verify', { ...own })
  expect(activity(db, reviewer).map((e) => [e.itemId, e.performed])).toEqual([
    [own.id, false],
    [ref.id, true],
    [own.id, true],
  ])
  db.prepare("UPDATE accounts SET role='member' WHERE id=?").run(reviewer.id)
  expect(activity(db, reviewer)).toEqual([])
  const current = activity(db, { ...reviewer, role: 'member' })
  expect(current.map((e) => e.itemId)).toEqual([own.id, own.id])
  expect(JSON.stringify(current)).not.toContain(manual.title)
})

it('checks actor identity by ID and active membership, even with a matching display name', () => {
  const ref = create()
  assign(ref)
  work(db, { ...reviewer, name: member.name }, 'verify', ref)
  expect(
    activity(db, member).find((e) => e.action === 'verify')?.performed,
  ).toBe(false)
  expect(activity(db, viewer)).toEqual([])
  expect(activity(db, { ...member, id: 'unknown' })).toEqual([])
  db.prepare('UPDATE accounts SET enabled=0 WHERE id=?').run(member.id)
  expect(activity(db, member)).toEqual([])
})
