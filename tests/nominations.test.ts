import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { Actor } from '../shared/work'
import { intake, inbox } from '../server/intake'
import { initWork, snapshot, work } from '../server/work'
import {
  nominate,
  nominations,
  reconcile,
  cancelPending,
} from '../server/nominations'

const owner: Actor = { id: 'o', role: 'owner', name: 'An' }
const member: Actor = { id: 'm', role: 'member', name: 'Bình' }
const reviewer: Actor = { id: 'r', role: 'reviewer', name: 'Chi' }
const viewer: Actor = { id: 'v', role: 'viewer', name: 'Duy' }
const pair = { ticket: 'T-01', sop: 'SOP-01' }
let db: DatabaseSync
beforeEach(() => {
  db = new DatabaseSync(':memory:')
  db.exec(`PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON;
    CREATE TABLE accounts(id TEXT PRIMARY KEY,name TEXT,role TEXT,enabled INTEGER DEFAULT 1);`)
  for (const actor of [owner, member, reviewer, viewer]) {
    db.prepare('INSERT INTO accounts(id,name,role) VALUES(?,?,?)').run(
      actor.id,
      actor.name,
      actor.role,
    )
  }
  initWork(db)
  for (const source of ['ticket', 'sop'])
    intake(db, owner, { action: 'sync', source })
  intake(db, owner, { action: 'link', ...pair })
})
afterEach(() => db.close())
function offer() {
  return {
    action: 'nominate',
    linkId: inbox(db, owner)!.links[0].linkId,
    uid: member.id,
    role: 'detect',
    title: 'Reported a settlement issue',
  }
}
function respond(actor: Actor, id: string, action: string, reason?: string) {
  nominate(db, actor, { action, id, reason })
}
function unlink() {
  const { links, revision } = inbox(db, owner)!
  intake(db, owner, {
    action: 'unlink',
    ...links[0],
    revision,
    reason: 'wrong_pair',
  })
}

it('shows only owner-selected fields before consent, even to a reviewer', () => {
  const input = offer()
  nominate(db, owner, input)
  const [mine] = nominations(db, member)
  expect(mine).toEqual({
    id: expect.any(String),
    uid: member.id,
    role: 'detect',
    title: input.title,
    state: 'offered',
    reason: '',
    itemId: '',
  })
  expect(nominations(db, owner)).toEqual([{ ...mine, linkId: input.linkId }])
  expect(nominations(db, reviewer)).toEqual([])
  expect(nominations(db, viewer)).toEqual([])
  expect(snapshot(db, owner).items).toHaveLength(0)
  expect(() => nominate(db, owner, input)).toThrow('CONFLICT')
  for (const actor of [viewer, reviewer, member])
    expect(() => nominate(db, actor, input)).toThrow('FORBIDDEN')
  for (const actor of [owner, reviewer, viewer]) {
    expect(() => respond(actor, mine.id, 'acceptNomination')).toThrow(
      'FORBIDDEN',
    )
    expect(() => respond(actor, mine.id, 'declineNomination')).toThrow(
      'FORBIDDEN',
    )
  }
  expect(() => respond(member, mine.id, 'cancelNomination')).toThrow(
    'FORBIDDEN',
  )
  expect(nominations(db, member)[0].state).toBe('offered')
})

it('rejects unavailable targets and unsafe summary text', () => {
  for (const title of [
    '',
    ' '.repeat(3),
    'x'.repeat(101),
    'me@example.com',
    'https://example.com',
    'example.com/path',
    'Review 1234567',
    'T-01',
    'See sop-01',
    offer().linkId,
    'Reviewed EXCEPTION   approval threshold',
  ]) {
    expect(() => nominate(db, owner, { ...offer(), title })).toThrow(
      'INVALID_INPUT',
    )
  }
  for (const uid of [owner.id, viewer.id, 'absent']) {
    expect(() => nominate(db, owner, { ...offer(), uid })).toThrow('FORBIDDEN')
  }
  expect(() => nominate(db, owner, { ...offer(), role: 'manager' })).toThrow(
    'INVALID_INPUT',
  )
  db.prepare('UPDATE accounts SET enabled=0 WHERE id=?').run(member.id)
  expect(() => nominate(db, owner, offer())).toThrow('FORBIDDEN')
  expect(nominations(db, owner)).toEqual([])
})

it('blocks imported source identifiers and titles without treating short IDs as letters in ordinary words', () => {
  unlink()
  intake(db, owner, {
    action: 'import',
    source: 'ticket',
    rows: [{ id: 'A', title: 'Private document', version: 1 }],
  })
  intake(db, owner, {
    action: 'import',
    source: 'sop',
    rows: [{ id: 'B', title: 'Sensitive record', version: 1 }],
  })
  intake(db, owner, { action: 'link', ticket: 'A', sop: 'B', revision: 2 })
  for (const title of [
    'Reviewed A',
    'B',
    'PRIVATE DOCUMENT',
    'Edited Sensitive record',
  ]) {
    expect(() => nominate(db, owner, { ...offer(), title })).toThrow(
      'INVALID_INPUT',
    )
  }
  nominate(db, owner, { ...offer(), title: 'Team feedback' })
  expect(nominations(db, member)[0].title).toBe('Team feedback')
})

it('retracts an already published role when its pairing disappears and rolls back with the outer transaction', () => {
  nominate(db, owner, { ...offer(), uid: reviewer.id })
  const [{ id }] = nominations(db, reviewer)
  respond(reviewer, id, 'acceptNomination')
  const ref = { id: nominations(db, reviewer)[0].itemId, version: 1 }
  work(db, owner, 'verify', ref)
  work(db, owner, 'grant', ref)
  work(db, reviewer, 'confirm', ref)
  work(db, reviewer, 'share', ref)
  expect(snapshot(db, viewer).credentials).toHaveLength(1)
  db.exec('BEGIN IMMEDIATE')
  unlink()
  reconcile(db, owner)
  expect(snapshot(db, viewer).credentials).toEqual([])
  expect(snapshot(db, reviewer).items[0]).toMatchObject({
    state: 'expired',
    confirmed: false,
    granted: false,
    shared: false,
  })
  db.exec('ROLLBACK')
  expect(snapshot(db, viewer).credentials).toHaveLength(1)
  expect(nominations(db, reviewer)[0].state).toBe('accepted')
})

it('blocks acceptance during an inquiry and requires a fresh ID after cancellation', () => {
  const input = offer()
  nominate(db, owner, input)
  const [{ id }] = nominations(db, member)
  expect(() => respond(member, id, 'inquireNomination', 'free text')).toThrow(
    'INVALID_INPUT',
  )
  respond(member, id, 'inquireNomination', 'scope')
  expect(() => respond(member, id, 'acceptNomination')).toThrow('INVALID_STATE')
  expect(() => nominate(db, owner, input)).toThrow('CONFLICT')
  respond(owner, id, 'cancelNomination')
  nominate(db, owner, input)
  const fresh = nominations(db, member).find((n) => n.state === 'offered')!
  expect(fresh.id).not.toBe(id)
  expect(() => respond(member, id, 'acceptNomination')).toThrow('INVALID_STATE')
  expect(nominations(db, member).find((n) => n.id === id)).toMatchObject({
    state: 'cancelled',
    reason: 'scope',
  })
})

it('retains an employee decline after inquiry, unlink and a fresh pairing of the same source IDs', () => {
  nominate(db, owner, offer())
  const [{ id }] = nominations(db, member)
  respond(member, id, 'inquireNomination', 'role')
  respond(member, id, 'declineNomination')
  expect(() => respond(owner, id, 'cancelNomination')).toThrow('INVALID_STATE')
  expect(() => nominate(db, owner, offer())).toThrow('CONFLICT')
  unlink()
  reconcile(db, owner)
  intake(db, owner, { action: 'link', ...pair, revision: 2 })
  expect(() => nominate(db, owner, offer())).toThrow('CONFLICT')
  expect(nominations(db, member)[0].state).toBe('declined')
  expect(snapshot(db, member).items).toEqual([])
})

it('creates only one pending contribution on acceptance and invalidates it on source change', () => {
  const input = offer()
  nominate(db, owner, input)
  const [{ id }] = nominations(db, member)
  respond(member, id, 'acceptNomination')
  const [record] = snapshot(db, member).items
  expect(record).toMatchObject({
    authorId: member.id,
    role: 'detect',
    state: 'pending',
    confirmed: false,
    granted: false,
    shared: false,
  })
  expect(nominations(db, member)[0]).toMatchObject({
    state: 'accepted',
    itemId: record.id,
  })
  expect(() => respond(member, id, 'acceptNomination')).toThrow('INVALID_STATE')
  expect(snapshot(db, member).items).toHaveLength(1)
  expect(() => respond(owner, id, 'cancelNomination')).toThrow('INVALID_STATE')
  intake(db, owner, { action: 'sync', source: 'sop', edition: 2 })
  reconcile(db, owner)
  expect(nominations(db, member)[0].state).toBe('expired')
  const after = snapshot(db, member).items[0]
  expect(after.id).toBe(record.id)
  expect(after.history.length).toBeGreaterThan(record.history.length)
  reconcile(db, owner)
  expect(snapshot(db, member).items[0]).toEqual(after)
  expect(snapshot(db, viewer).credentials).toEqual([])
})

it('blocks acceptance against stale links and expires outstanding invitations', () => {
  const input = offer()
  nominate(db, owner, input)
  const [{ id }] = nominations(db, member)
  unlink()
  expect(() => respond(member, id, 'acceptNomination')).toThrow('STALE_VERSION')
  expect(() => nominate(db, owner, input)).toThrow('STALE_VERSION')
  reconcile(db, owner)
  expect(nominations(db, member)[0].state).toBe('expired')
  expect(snapshot(db, owner).items).toEqual([])
})

it('rechecks current membership and cancels only the departing recipient’s pending offers', () => {
  nominate(db, owner, offer())
  nominate(db, owner, { ...offer(), uid: reviewer.id })
  const [{ id }] = nominations(db, member)
  respond(member, id, 'inquireNomination', 'other')
  db.prepare("UPDATE accounts SET role='viewer' WHERE id=?").run(member.id)
  expect(nominations(db, member)).toEqual([])
  expect(() => respond(member, id, 'acceptNomination')).toThrow('FORBIDDEN')
  cancelPending(db, member.id)
  expect(nominations(db, owner).find((n) => n.id === id)?.state).toBe(
    'cancelled',
  )
  expect(nominations(db, reviewer)[0].state).toBe('offered')
})
