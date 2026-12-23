import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { inbox, intake } from '../server/intake'
import { initWork, snapshot } from '../server/work'
import type { Actor } from '../shared/work'

const owner: Actor = { role: 'owner', name: 'An', id: 'owner-1' }
const pair = { ticket: 'T-01', sop: 'SOP-01' }
const link = { action: 'link', ...pair }
const empty = { pending: [], links: [], history: [], revision: 0 }
const matched = { ...pair, linkId: expect.any(String) }
let db: DatabaseSync
beforeEach(() => {
  db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF')
  initWork(db)
})
afterEach(() => db.close())
function sync(source: string, reverse = false) {
  intake(db, owner, { action: 'sync', source, reverse })
}

it('retains pending records and confirmations when the workspace is reopened', () => {
  const dir = mkdtempSync(join(tmpdir(), 'curnul-intake-'))
  const path = join(dir, 'workspace.sqlite')
  let workspace = new DatabaseSync(path)
  try {
    intake(workspace, owner, { action: 'sync', source: 'ticket' })
    intake(workspace, owner, { action: 'sync', source: 'sop' })
    intake(workspace, owner, link)
    workspace.close()
    workspace = new DatabaseSync(path)
    expect(inbox(workspace, owner)?.pending).toHaveLength(6)
    expect(inbox(workspace, owner)?.links).toEqual([matched])
    const first = inbox(workspace, owner)!
    intake(workspace, owner, {
      action: 'unlink',
      ...first.links[0],
      reason: 'other',
      revision: first.revision,
    })
    const corrected = inbox(workspace, owner)!
    workspace.close()
    workspace = new DatabaseSync(path)
    expect(inbox(workspace, owner)).toEqual(corrected)
    expect(corrected.revision).toBe(2)
    expect(corrected.history).toHaveLength(1)
    expect(inbox(db, owner)).toEqual(empty)
  } finally {
    if (workspace.isOpen) workspace.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

it('stages both sources in either order without auto-linking or publishing', () => {
  expect(inbox(db, owner)).toEqual(empty)
  sync('sop', true)
  expect(inbox(db, owner)?.pending).toHaveLength(5)
  expect(() => intake(db, owner, link)).toThrow('NOT_FOUND')
  sync('ticket')
  const initial = inbox(db, owner)!
  expect(initial.pending.map((e) => e.id)).toEqual([
    'T-01',
    'T-02',
    'T-03',
    'SOP-01',
    'SOP-02',
    'SOP-03',
    'SOP-04',
    'SOP-05',
  ])
  expect(initial.links).toEqual([])
  sync('ticket', true)
  sync('sop')
  expect(inbox(db, owner)).toEqual(initial)
  intake(db, owner, { ...link, revision: 0 })
  intake(db, owner, { ...link, revision: 0 })
  expect(() => intake(db, owner, link)).toThrow('CONFLICT')
  sync('ticket')
  sync('sop', true)
  expect(inbox(db, owner)).toEqual({
    pending: initial.pending.filter(
      (e) => e.id !== pair.ticket && e.id !== pair.sop,
    ),
    links: [matched],
    revision: 1,
    history: [],
  })
  expect(snapshot(db, owner)).toEqual({ items: [], credentials: [] })
  expect(snapshot(db, { ...owner, role: 'viewer' })).toEqual({
    items: [],
    credentials: [],
  })
})

it('rejects either endpoint being reused and leaves the original confirmation intact', () => {
  sync('ticket')
  sync('sop')
  intake(db, owner, link)
  expect(() =>
    intake(db, owner, { ...link, sop: 'SOP-02', revision: 1 }),
  ).toThrow('CONFLICT')
  expect(() =>
    intake(db, owner, { ...link, ticket: 'T-02', revision: 1 }),
  ).toThrow('CONFLICT')
  expect(inbox(db, owner)?.links).toEqual([matched])
})

it('corrects a pair without resurrecting it on a stale retry or deleting a later generation', () => {
  sync('ticket')
  sync('sop')
  intake(db, owner, link)
  const first = inbox(db, owner)!
  const undo = {
    action: 'unlink',
    ...first.links[0],
    revision: 1,
    reason: 'wrong_pair',
  }
  for (const role of ['member', 'viewer', 'reviewer'] as const) {
    expect(() => intake(db, { ...owner, role }, undo)).toThrow('FORBIDDEN')
  }
  expect(() => intake(db, owner, { ...undo, reason: 'arbitrary' })).toThrow(
    'INVALID_INPUT',
  )
  expect(() => intake(db, owner, { ...undo, sop: 'SOP-03' })).toThrow(
    'CONFLICT',
  )
  expect(() => intake(db, owner, { ...undo, revision: undefined })).toThrow(
    'CONFLICT',
  )
  expect(inbox(db, owner)).toEqual(first)
  intake(db, owner, undo)
  const corrected = inbox(db, owner)!
  expect(corrected.pending).toHaveLength(8)
  expect(corrected.history).toEqual([
    { ...pair, reason: 'wrong_pair', at: expect.any(String) },
  ])
  expect(corrected.revision).toBe(2)
  expect(() => intake(db, owner, link)).toThrow('CONFLICT')
  expect(() => intake(db, owner, { ...link, revision: 0 })).toThrow('CONFLICT')
  expect(() => intake(db, owner, undo)).toThrow('CONFLICT')
  intake(db, owner, { ...link, revision: 2 })
  const fresh = inbox(db, owner)!
  expect(fresh.links[0].linkId).not.toBe(undo.linkId)
  intake(db, owner, { ...link, revision: 2 })
  expect(() => intake(db, owner, { ...undo, revision: 3 })).toThrow('CONFLICT')
  expect(() => intake(db, owner, { ...link, revision: 0 })).toThrow('CONFLICT')
  expect(inbox(db, owner)).toEqual(fresh)
  intake(db, owner, {
    ...undo,
    ...fresh.links[0],
    revision: 3,
    reason: 'duplicate',
  })
  intake(db, owner, { ...link, sop: 'SOP-02', revision: 4 })
  expect(inbox(db, owner)?.history.map((e) => e.reason)).toEqual([
    'duplicate',
    'wrong_pair',
  ])
  expect(inbox(db, owner)?.revision).toBe(5)
})

it('migrates legacy confirmations once and preserves their owner, time and stable identities', () => {
  db.exec(`
    CREATE TABLE intake_events(source TEXT NOT NULL,id TEXT NOT NULL,title TEXT NOT NULL,PRIMARY KEY(source,id)) STRICT;
    CREATE TABLE intake_links(ticket TEXT PRIMARY KEY,sop TEXT NOT NULL UNIQUE,confirmed_by TEXT NOT NULL,confirmed_at TEXT NOT NULL) STRICT;
    INSERT INTO intake_events VALUES('ticket','T-01','A'),('ticket','T-02','B'),('sop','SOP-01','A'),('sop','SOP-02','B');
    INSERT INTO intake_links VALUES('T-01','SOP-01','legacy','then'),('T-02','SOP-02','legacy','then');
  `)
  const initial = inbox(db, owner)!
  expect(initial.revision).toBe(2)
  expect(initial.links[0].linkId).toBeTruthy()
  expect(initial.links[1].linkId).not.toBe(initial.links[0].linkId)
  expect(inbox(db, owner)).toEqual(initial)
  expect(
    db
      .prepare(
        "SELECT confirmed_by,confirmed_at FROM intake_links WHERE ticket='T-01'",
      )
      .get(),
  ).toEqual({ confirmed_by: 'legacy', confirmed_at: 'then' })
  const undo = {
    action: 'unlink',
    ...initial.links[0],
    reason: 'other',
    revision: 2,
  }
  db.exec('BEGIN IMMEDIATE')
  intake(db, owner, undo)
  db.exec('ROLLBACK')
  expect(inbox(db, owner)).toEqual(initial)
  intake(db, owner, undo)
  expect(inbox(db, owner)?.pending).toHaveLength(2)
  expect(inbox(db, owner)?.links).toEqual([initial.links[1]])
})

it('preserves a committed source when the second batch fails partway and resumes on replay', () => {
  sync('ticket')
  const saved = inbox(db, owner)
  db.exec(
    "CREATE TRIGGER interrupted BEFORE INSERT ON intake_events WHEN NEW.id='SOP-03' BEGIN SELECT RAISE(ABORT,'INTERRUPTED'); END",
  )
  expect(() => sync('sop')).toThrow('INTERRUPTED')
  expect(inbox(db, owner)).toEqual(saved)
  db.exec('DROP TRIGGER interrupted')
  sync('sop', true)
  expect(inbox(db, owner)?.pending).toHaveLength(8)
  db.exec('BEGIN IMMEDIATE')
  intake(db, owner, link)
  db.exec('ROLLBACK')
  expect(inbox(db, owner)?.links).toEqual([])
})

it('hides staged data from every non-owner and rejects malformed selections', () => {
  sync('ticket')
  sync('sop')
  for (const role of ['reviewer', 'member', 'viewer'] as const) {
    const actor = { ...owner, role }
    expect(inbox(db, actor)).toBeNull()
    expect(() => intake(db, actor, link)).toThrow('FORBIDDEN')
    expect(() => intake(db, actor, { action: 'sync', source: 'sop' })).toThrow(
      'FORBIDDEN',
    )
  }
  expect(() => sync('file')).toThrow('INVALID_INPUT')
  expect(() =>
    intake(db, owner, { action: 'sync', source: 'ticket', reverse: 'true' }),
  ).toThrow('INVALID_INPUT')
  expect(() => intake(db, owner, { ...link, ticket: 'SOP-01' })).toThrow(
    'NOT_FOUND',
  )
  expect(() => intake(db, owner, { ...link, sop: null })).toThrow(
    'INVALID_INPUT',
  )
  expect(inbox(db, owner)?.links).toEqual([])
})
