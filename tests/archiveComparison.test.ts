import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { compareArchives } from '../server/archiveComparison'
import { initWork, persistEvent } from '../server/work'
import type { Actor, Item } from '../shared/work'

const owner: Actor = {
  id: 'secret-owner-id',
  name: 'Private owner',
  role: 'owner',
}
const author: Actor = {
  id: 'secret-author-id',
  name: 'Private author',
  role: 'member',
}
const counts = {
  added: 0,
  missing: 0,
  unchanged: 0,
  advanced: 0,
  regressed: 0,
  diverged: 0,
}
const empty = {
  items: counts,
  events: { before: 0, after: 0 },
  sources: counts,
  membership: { added: 0, missing: 0, roleChanged: 0 },
  policyChanged: false,
}

function archive() {
  const db = new DatabaseSync(':memory:')
  initWork(db)
  db.exec(
    `CREATE TABLE accounts(id TEXT PRIMARY KEY,name TEXT,role TEXT,enabled INTEGER,secret TEXT) STRICT`,
  )
  for (const actor of [owner, author])
    db.prepare('INSERT INTO accounts VALUES(?,?,?,1,?)').run(
      actor.id,
      actor.name,
      actor.role,
      'synthetic secret',
    )
  return db
}

let before: DatabaseSync
let after: DatabaseSync
beforeEach(() => {
  before = archive()
  after = archive()
})
afterEach(() => {
  before.close()
  after.close()
})

function record(db: DatabaseSync, id: string, length = 1) {
  const item: Omit<Item, 'history'> = {
    id,
    authorId: author.id,
    author: author.name,
    title: 'Private title',
    role: 'test',
    source: 'Private source ' + id,
    evidence: 'Private evidence',
    version: 1,
    state: 'pending',
    reviewer: '',
    note: '',
    confirmed: false,
    granted: false,
    shared: false,
    updated: '2026-01-01T00:00:00.000Z',
  }
  persistEvent(db, item, author, 'create', '')
  if (length >= 2) {
    item.state = 'verified'
    item.reviewer = owner.name
    persistEvent(db, item, owner, 'verify', 'Private review note')
  }
  if (length >= 3) {
    item.granted = true
    persistEvent(db, item, owner, 'grant', '')
  }
}

it('compares ordered per-item prefixes independently of global sequence numbers and returns aggregates only', () => {
  record(before, 'removed')
  record(before, 'advanced', 2)
  record(before, 'regressed', 3)
  record(before, 'same', 2)
  record(before, 'edited')
  record(after, 'same', 2)
  record(after, 'added')
  record(after, 'regressed', 2)
  record(after, 'advanced', 3)
  record(after, 'edited')
  after.exec(
    "UPDATE work_items SET data=json_set(data,'$.evidence','Replaced') WHERE id='edited'",
  )
  for (const db of [before, after]) db.exec('PRAGMA query_only=ON')
  expect(compareArchives(before, after)).toStrictEqual({
    ...empty,
    items: {
      added: 1,
      missing: 1,
      advanced: 1,
      regressed: 1,
      unchanged: 1,
      diverged: 1,
    },
    events: { before: 9, after: 9 },
  })
})

it.each([
  "actor='secret-owner-id'",
  "actor_role='reviewer'",
  "event=json_set(event,'$.note','Changed note')",
  "revision=json_set(revision,'$.evidence','Changed evidence')",
  'revision=NULL',
])(
  'rejects a false prefix even when only the first event differs in %s',
  (change) => {
    record(before, 'private-id', 2)
    record(after, 'private-id', 3)
    after.exec('UPDATE work_history SET ' + change + ' WHERE seq=1')
    for (const [left, right, a, b] of [
      [before, after, 2, 3],
      [after, before, 3, 2],
    ] as const)
      expect(compareArchives(left, right)).toStrictEqual({
        ...empty,
        items: { ...counts, diverged: 1 },
        events: { before: a, after: b },
      })
  },
)

it('detects reordered events despite identical counts, timestamps and current item data', () => {
  for (const db of [before, after]) record(db, 'private-id', 3)
  after.exec('UPDATE work_history SET seq=4 WHERE seq=2')
  expect(compareArchives(before, after)).toStrictEqual({
    ...empty,
    items: { ...counts, diverged: 1 },
    events: { before: 3, after: 3 },
  })
})

it('compares source and ID together, treating withdrawals as versioned records', () => {
  for (const db of [before, after])
    db.exec(
      'CREATE TABLE intake_events(source TEXT,id TEXT,title TEXT,version INTEGER,PRIMARY KEY(source,id)) STRICT',
    )
  before.exec(`INSERT INTO intake_events VALUES
    ('ticket','shared','Private title',2), ('sop','shared','',4),
    ('ticket','moved','Private title',1), ('ticket','same','',2),
    ('sop','edited','Private draft',1), ('sop','withdrawn','Private report',2)`)
  after.exec(`INSERT INTO intake_events VALUES
    ('ticket','shared','',3), ('sop','shared','Private title',3),
    ('sop','moved','Private title',1), ('ticket','same','',2),
    ('sop','edited','Private replacement',1), ('sop','withdrawn','',2)`)
  expect(compareArchives(before, after)).toStrictEqual({
    ...empty,
    sources: {
      added: 1,
      missing: 1,
      advanced: 1,
      regressed: 1,
      unchanged: 1,
      diverged: 2,
    },
  })
})

it('uses version one for legacy sources without migrating either database', () => {
  before.exec(`CREATE TABLE intake_events(source TEXT,id TEXT,title TEXT);
    INSERT INTO intake_events VALUES ('ticket','private-id','Private title');
    PRAGMA query_only=ON`)
  expect(compareArchives(before, after)).toStrictEqual({
    ...empty,
    sources: { ...counts, missing: 1 },
  })
  after.exec(`CREATE TABLE intake_events(source TEXT,id TEXT,title TEXT,version INTEGER);
    INSERT INTO intake_events VALUES ('ticket','private-id','Private title',1)`)
  expect(compareArchives(before, after)).toStrictEqual({
    ...empty,
    sources: { ...counts, unchanged: 1 },
  })
  after.exec('UPDATE intake_events SET version=2')
  expect(compareArchives(before, after)).toStrictEqual({
    ...empty,
    sources: { ...counts, advanced: 1 },
  })
  expect(compareArchives(after, before)).toStrictEqual({
    ...empty,
    sources: { ...counts, regressed: 1 },
  })
})

it('counts retained identities by ID and role without comparing names or login material', () => {
  after.exec("UPDATE accounts SET enabled=0, name='Redacted', secret=''")
  expect(compareArchives(before, after)).toStrictEqual(empty)
  before.exec(
    "INSERT INTO accounts VALUES('previous','Same name','member',1,'')",
  )
  after.exec(`INSERT INTO accounts VALUES('next','Same name','member',0,'');
    UPDATE accounts SET role='reviewer' WHERE role='member'`)
  expect(compareArchives(before, after)).toStrictEqual({
    ...empty,
    membership: { added: 1, missing: 1, roleChanged: 1 },
  })
})

it('distinguishes lock, revision and guard changes while supporting pre-guard policies', () => {
  after.exec(`CREATE TABLE workspace_pilot(id INTEGER PRIMARY KEY,locked INTEGER,revision INTEGER,guard TEXT);
    INSERT INTO workspace_pilot VALUES(1,0,0,NULL)`)
  const changed = { ...empty, policyChanged: true }
  expect(compareArchives(before, after)).toStrictEqual(empty)
  after.exec('UPDATE workspace_pilot SET revision=2')
  expect(compareArchives(before, after)).toStrictEqual(changed)
  before.exec(`CREATE TABLE workspace_pilot(id INTEGER PRIMARY KEY,locked INTEGER,revision INTEGER);
    INSERT INTO workspace_pilot VALUES(1,1,2)`)
  expect(compareArchives(before, after)).toStrictEqual(changed)
  after.exec('UPDATE workspace_pilot SET locked=1')
  expect(compareArchives(before, after)).toStrictEqual(empty)
  const guard = JSON.stringify({
    roster: ['private-approver'],
    retired: [],
    pendingUntil: null,
  })
  after.prepare('UPDATE workspace_pilot SET guard=?').run(guard)
  expect(compareArchives(before, after)).toStrictEqual(changed)
  before.exec('ALTER TABLE workspace_pilot ADD COLUMN guard TEXT')
  before.prepare('UPDATE workspace_pilot SET guard=?').run(guard)
  expect(compareArchives(before, after)).toStrictEqual(empty)
  after.exec(
    "UPDATE workspace_pilot SET guard=json_set(guard,'$.pendingUntil',111)",
  )
  expect(compareArchives(before, after)).toStrictEqual(changed)
})

it('counts direction from the first archive and rejects changed authors even on longer histories', () => {
  record(before, 'first')
  record(after, 'first', 2)
  record(after, 'second')
  after.exec("INSERT INTO accounts VALUES('new','New','member',1,'')")
  expect(compareArchives(before, after)).toStrictEqual({
    ...empty,
    items: { ...counts, added: 1, advanced: 1 },
    events: { before: 1, after: 3 },
    membership: { ...empty.membership, added: 1 },
  })
  after.exec(
    "UPDATE work_items SET data=json_set(data,'$.authorId','new') WHERE id='first'",
  )
  expect(compareArchives(after, before)).toStrictEqual({
    ...empty,
    items: { ...counts, missing: 1, diverged: 1 },
    events: { before: 3, after: 1 },
    membership: { ...empty.membership, missing: 1 },
  })
})

it.each([
  'DROP TABLE work_history',
  'DELETE FROM work_history',
  "UPDATE work_items SET data=json_set(data,'$.id','secret-other-id')",
  "DELETE FROM accounts WHERE role='member'",
  'CREATE TABLE workspace_pilot(id INTEGER,locked INTEGER,revision INTEGER)',
  "CREATE TABLE intake_events AS SELECT 'ticket' source,'private-id' id,'private title' title,0 version",
  'PRAGMA foreign_keys=OFF; DELETE FROM work_items',
])(
  'refuses invalid archive structure without revealing row details for %s',
  (sql) => {
    record(after, 'private-id')
    after.exec(sql)
    expect(() => compareArchives(before, after)).toThrow(/^INVALID_ARCHIVE$/)
  },
)
