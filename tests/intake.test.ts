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
const empty = { pending: [], links: [], history: [], changes: [], revision: 0 }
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
    changes: [],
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
  expect(inbox(db, owner)?.pending.map((e) => e.version)).toEqual([1, 1])
  expect(inbox(db, owner)?.links).toEqual([initial.links[1]])
})

it.each(['ticket', 'sop'] as const)(
  'reopens only the affected pair after %s edition 2',
  (source) => {
    sync('ticket')
    sync('sop')
    intake(db, owner, link)
    intake(db, owner, {
      action: 'link',
      ticket: 'T-02',
      sop: 'SOP-02',
      revision: 1,
    })
    const prior = inbox(db, owner)!
    const update = { action: 'sync', source, edition: 2, reverse: true }
    intake(db, owner, update)
    const updated = inbox(db, owner)!
    expect(updated.revision).toBe(3)
    expect(updated.links).toEqual([prior.links[1]])
    expect(
      updated.pending.filter((e) => e.version === 2).map((e) => e.id),
    ).toEqual([pair[source]])
    expect(updated.history).toEqual([
      { ...pair, reason: 'source_changed', at: expect.any(String) },
    ])
    expect(updated.changes).toEqual([
      {
        source,
        id: pair[source],
        before: 'Exception approval threshold',
        after: 'Revised exception approval threshold',
        version: 2,
        at: updated.history[0].at,
      },
    ])
    expect(() => intake(db, owner, { ...link, revision: 2 })).toThrow(
      'CONFLICT',
    )
    sync(source)
    intake(db, owner, update)
    expect(inbox(db, owner)).toEqual(updated)
    intake(db, owner, { ...link, revision: 3 })
    expect(inbox(db, owner)?.revision).toBe(4)
    expect(inbox(db, owner)?.links[0].linkId).not.toBe(prior.links[0].linkId)
  },
)

it('tracks unpaired revisions, ignores older versions and isolates identical IDs by source', () => {
  const upload = (source: string, version: number, title: string) =>
    intake(db, owner, {
      action: 'import',
      source,
      rows: [{ id: 'A', title, version }],
    })
  upload('ticket', 4, 'old')
  upload('sop', 1, 'independent')
  expect(inbox(db, owner)?.revision).toBe(0)
  upload('ticket', 3, 'ignored')
  upload('ticket', 5, 'new')
  upload('ticket', 7, 'latest')
  upload('ticket', 7, 'latest')
  const result = inbox(db, owner)!
  expect(result.revision).toBe(2)
  expect(result.history).toEqual([])
  expect(result.pending).toEqual([
    { source: 'ticket', id: 'A', title: 'latest', version: 7 },
    { source: 'sop', id: 'A', title: 'independent', version: 1 },
  ])
  expect(result.changes.map((c) => [c.before, c.after, c.version])).toEqual([
    ['new', 'latest', 7],
    ['old', 'new', 5],
  ])
})

it('rolls back earlier imports, pair invalidation and history on same-version conflict', () => {
  sync('ticket')
  sync('sop')
  intake(db, owner, link)
  const initial = inbox(db, owner)
  const batch = {
    action: 'import',
    source: 'ticket',
    rows: [
      { id: 'T-01', title: 'Amended', version: 2 },
      { id: 'T-99', title: 'New row', version: 1 },
      { id: 'T-02', title: 'Conflicting title', version: 1 },
    ],
  }
  expect(() => intake(db, owner, batch)).toThrow('CONFLICT')
  expect(inbox(db, owner)).toEqual(initial)
  expect(() => intake(db, { ...owner, role: 'member' }, batch)).toThrow(
    'FORBIDDEN',
  )
  expect(() =>
    intake(db, owner, { action: 'sync', source: 'ticket', edition: 3 }),
  ).toThrow('INVALID_INPUT')
  expect(() =>
    intake(db, owner, {
      ...batch,
      rows: [{ id: 'T-01', title: 'Bad', version: 0 }],
    }),
  ).toThrow('INVALID_INPUT')
  expect(() =>
    intake(db, owner, {
      action: 'unlink',
      ...initial!.links[0],
      reason: 'source_changed',
      revision: 1,
    }),
  ).toThrow('INVALID_INPUT')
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

it('summarizes all four import outcomes and preserves sample slots at capacity', () => {
  const rows = Array.from({ length: 200 }, (_, i) => ({
    id: 'R-' + i,
    title: 'Example',
    version: 2,
  }))
  const upload = { action: 'import', source: 'ticket', rows }
  expect(intake(db, owner, upload)).toEqual({
    added: 200,
    updated: 0,
    unchanged: 0,
    older: 0,
  })
  expect(inbox(db, owner)?.revision).toBe(0)
  const mix = [
    { ...rows[0], version: 3, title: 'Updated' },
    rows[1],
    { ...rows[2], version: 1 },
  ]
  expect(intake(db, owner, { ...upload, rows: mix })).toEqual({
    added: 0,
    updated: 1,
    unchanged: 1,
    older: 1,
  })
  const original = inbox(db, owner)
  expect(() =>
    intake(db, owner, { ...upload, source: 'sop', rows: rows.slice(0, 1) }),
  ).toThrow('CAPACITY')
  expect(inbox(db, owner)).toEqual(original)
  expect(
    intake(db, owner, { action: 'sync', source: 'ticket', edition: 2 }),
  ).toEqual({ added: 3, updated: 0, unchanged: 0, older: 0 })
  expect(intake(db, owner, { action: 'sync', source: 'ticket' })).toEqual({
    added: 0,
    updated: 0,
    unchanged: 2,
    older: 1,
  })
  sync('sop')
  expect(inbox(db, owner)?.pending).toHaveLength(208)
  expect(inbox(db, owner)?.revision).toBe(1)
})

it('limits both views to the latest 100 events but preserves the full audit trail', () => {
  sync('ticket')
  sync('sop')
  for (let i = 1; i <= 101; i++) {
    const revision = (i - 1) * 2
    intake(db, owner, { ...link, revision })
    if (i === 1) {
      intake(db, owner, {
        action: 'unlink',
        ...inbox(db, owner)!.links[0],
        revision: 1,
        reason: 'other',
      })
    } else {
      intake(db, owner, {
        action: 'import',
        source: 'ticket',
        rows: [{ id: 'T-01', title: 'Version ' + i, version: i }],
      })
    }
  }
  intake(db, owner, { action: 'sync', source: 'sop', edition: 2 })
  const result = inbox(db, owner)!
  expect(result.revision).toBe(203)
  expect(result.changes).toHaveLength(100)
  expect(result.history).toHaveLength(100)
  expect(
    result.history.every((entry) => entry.reason === 'source_changed'),
  ).toBe(true)
  expect(result.changes[0].source).toBe('sop')
  expect(result.changes.at(-1)?.version).toBe(3)
  expect(db.prepare('SELECT count(*) AS n FROM intake_changes').get()?.n).toBe(
    101,
  )
  expect(
    db.prepare('SELECT count(*) AS n FROM intake_corrections').get()?.n,
  ).toBe(1)
})

const withdrawn = (id: string, version: number) => ({
  id,
  version,
  withdrawn: true,
})
const upload = (source: 'ticket' | 'sop', ...rows: unknown[]) =>
  intake(db, owner, { action: 'import', source, rows })

it.each(['ticket', 'sop'] as const)(
  'withdraws a paired %s once and requires fresh confirmation after restoration',
  (source) => {
    sync('ticket')
    sync('sop')
    intake(db, owner, link)
    const original = inbox(db, owner)!.links[0]
    const id = pair[source]
    const tombstone = withdrawn(id, 3)
    expect(upload(source, tombstone)).toEqual({
      added: 0,
      updated: 1,
      unchanged: 0,
      older: 0,
    })
    const result = inbox(db, owner)!
    expect(result).toMatchObject({
      revision: 2,
      links: [],
      withdrawn: [{ source, id, version: 3 }],
      history: [{ ...pair, reason: 'source_changed', at: expect.any(String) }],
      changes: [
        {
          source,
          id,
          version: 3,
          before: 'Exception approval threshold',
          after: '',
          at: expect.any(String),
        },
      ],
    })
    expect(result.pending).toHaveLength(7)
    expect(result.pending.some((r) => r.id === id)).toBe(false)
    expect(
      result.pending.some(
        (r) => r.id === pair[source === 'sop' ? 'ticket' : 'sop'],
      ),
    ).toBe(true)
    expect(() => intake(db, owner, { ...link, revision: 1 })).toThrow(
      'CONFLICT',
    )
    expect(() => intake(db, owner, { ...link, revision: 2 })).toThrow(
      'NOT_FOUND',
    )
    expect(upload(source, tombstone)).toMatchObject({ unchanged: 1 })
    expect(upload(source, { id, title: 'Stale', version: 2 })).toMatchObject({
      older: 1,
    })
    expect(() => upload(source, { id, title: 'Equal', version: 3 })).toThrow(
      'CONFLICT',
    )
    sync(source, true)
    expect(inbox(db, owner)).toEqual(result)
    expect(upload(source, { id, version: 4, title: 'Restored' })).toMatchObject(
      { updated: 1 },
    )
    const restored = inbox(db, owner)!
    expect(restored).not.toHaveProperty('withdrawn')
    expect(restored.links).toHaveLength(0)
    expect(restored.pending).toContainEqual({
      source,
      id,
      version: 4,
      title: 'Restored',
    })
    expect(restored.changes[0]).toMatchObject({
      source,
      id,
      version: 4,
      before: '',
      after: 'Restored',
    })
    expect(restored.history).toEqual(result.history)
    expect(upload(source, tombstone)).toMatchObject({ older: 1 })
    expect(() => upload(source, withdrawn(id, 4))).toThrow('CONFLICT')
    expect(() => intake(db, owner, { ...link, revision: 2 })).toThrow(
      'CONFLICT',
    )
    intake(db, owner, { ...link, revision: 3 })
    expect(inbox(db, owner)!.links[0].linkId).not.toEqual(original.linkId)
  },
)

it('reserves unseen withdrawals in source and ID order and rejects malformed withdrawal shapes', () => {
  expect(upload('sop', withdrawn('B', 3), withdrawn('A', 3))).toEqual({
    added: 2,
    updated: 0,
    unchanged: 0,
    older: 0,
  })
  upload('ticket', withdrawn('A', 2))
  expect(inbox(db, owner)).toEqual({
    ...empty,
    withdrawn: [
      { source: 'ticket', id: 'A', version: 2 },
      { source: 'sop', id: 'A', version: 3 },
      { source: 'sop', id: 'B', version: 3 },
    ],
  })
  expect(upload('sop', withdrawn('A', 4), withdrawn('B', 2))).toEqual({
    added: 0,
    updated: 1,
    unchanged: 0,
    older: 1,
  })
  const result = inbox(db, owner)!
  expect(result.revision).toBe(1)
  expect(result.changes).toEqual([
    {
      source: 'sop',
      id: 'A',
      before: '',
      after: '',
      version: 4,
      at: expect.any(String),
    },
  ])
  for (const actor of ['member', 'viewer', 'reviewer'] as const)
    expect(inbox(db, { ...owner, role: actor })).toBeNull()
  for (const row of [
    { id: 'A', version: 5, title: '' },
    { id: 'A', version: 5, title: '   ' },
    { id: 'A', version: 5 },
    { ...withdrawn('A', 5), title: undefined },
    { ...withdrawn('A', 5), title: 'Fake' },
    { ...withdrawn('A', 5), extra: 1 },
    { ...withdrawn('A', 5), withdrawn: false },
    { ...withdrawn('A', 5), withdrawn: 'true' },
    withdrawn('A', 0),
    withdrawn('A', 1.5),
    withdrawn(' ', 5),
  ])
    expect(() => upload('sop', row)).toThrow('INVALID_INPUT')
  expect(inbox(db, owner)).toEqual(result)
})

it('rolls back an earlier withdrawal, unlink and history if a later row conflicts', () => {
  sync('ticket')
  sync('sop')
  intake(db, owner, link)
  const before = inbox(db, owner)
  expect(() =>
    upload(
      'ticket',
      withdrawn('T-01', 2),
      withdrawn('X', 1),
      withdrawn('T-02', 1),
    ),
  ).toThrow('CONFLICT')
  expect(inbox(db, owner)).toEqual(before)
  db.exec('BEGIN IMMEDIATE')
  upload('ticket', withdrawn('T-01', 2))
  expect(inbox(db, owner)!.links).toHaveLength(0)
  db.exec('ROLLBACK')
  expect(inbox(db, owner)).toEqual(before)
})

it('counts all withdrawals against capacity and permits later versions in place', () => {
  upload(
    'ticket',
    ...Array.from({ length: 200 }, (_, i) => withdrawn('R-' + i, 1)),
  )
  sync('ticket')
  sync('sop')
  const original = inbox(db, owner)!
  expect(original.pending).toHaveLength(8)
  expect(original.withdrawn).toHaveLength(200)
  expect(() => upload('sop', withdrawn('R-0', 1))).toThrow('CAPACITY')
  expect(inbox(db, owner)).toEqual(original)
  expect(
    upload('ticket', { id: 'R-0', version: 2, title: 'Returned' }),
  ).toMatchObject({ added: 0, updated: 1 })
  expect(inbox(db, owner)!.withdrawn).toHaveLength(199)
})
