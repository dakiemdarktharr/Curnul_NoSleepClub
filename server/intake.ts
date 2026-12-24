import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { FeedRow } from '../shared/import.js'
import type { Actor } from '../shared/work.js'

type Source = 'ticket' | 'sop'
type Row = { id: string; title: string; version: number }
export type IntakeStats = {
  added: number
  updated: number
  unchanged: number
  older: number
}
export type Inbox = {
  pending: (Row & { source: Source })[]
  withdrawn?: { source: Source; id: string; version: number }[]
  changes: {
    source: Source
    id: string
    before: string
    after: string
    version: number
    at: string
  }[]
  links: { ticket: string; sop: string; linkId: string }[]
  history: {
    ticket: string
    sop: string
    reason: 'wrong_pair' | 'duplicate' | 'other' | 'source_changed'
    at: string
  }[]
  revision: number
}

// Local fixtures and prevalidated rows are the only inputs. No URL is opened.
const fixtures = {
  ticket: [
    ['T-01', 'Exception approval threshold'],
    ['T-02', 'Overnight settlement'],
    ['T-03', 'Disputed transfer'],
  ],
  sop: [
    ['SOP-01', 'Exception approval threshold'],
    ['SOP-02', 'Settlement checklist'],
    ['SOP-03', 'Transfer investigation'],
    ['SOP-04', 'Balance reconciliation'],
    ['SOP-05', 'End-of-day archive'],
  ],
} as const

// Keep the original confirmation metadata and give pre-migration pairings
// stable identities. The migration joins the caller's transaction.
function ensureSchema(db: DatabaseSync) {
  db.exec('SAVEPOINT intake_schema')
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS intake_events (
        source TEXT NOT NULL CHECK(source IN ('ticket','sop')),
        id TEXT NOT NULL, title TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, PRIMARY KEY(source,id)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS intake_links (
        ticket TEXT PRIMARY KEY, sop TEXT NOT NULL UNIQUE,
        confirmed_by TEXT NOT NULL, confirmed_at TEXT NOT NULL,
        link_id TEXT NOT NULL, linked_revision INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS intake_corrections (
        revision INTEGER PRIMARY KEY, link_id TEXT NOT NULL UNIQUE,
        ticket TEXT NOT NULL, sop TEXT NOT NULL,
        confirmed_by TEXT NOT NULL, confirmed_at TEXT NOT NULL,
        corrected_by TEXT NOT NULL, at TEXT NOT NULL,
        reason TEXT NOT NULL CHECK(reason IN ('wrong_pair','duplicate','other'))
      ) STRICT;
      CREATE TABLE IF NOT EXISTS intake_changes (
        revision INTEGER PRIMARY KEY, source TEXT NOT NULL, id TEXT NOT NULL,
        before TEXT NOT NULL, after TEXT NOT NULL, version INTEGER NOT NULL,
        at TEXT NOT NULL, actor TEXT NOT NULL,
        link_id TEXT, ticket TEXT, sop TEXT, confirmed_by TEXT, confirmed_at TEXT
      ) STRICT;
    `)
    if (
      !db
        .prepare(
          "SELECT 1 FROM pragma_table_info('intake_events') WHERE name='version'",
        )
        .get()
    ) {
      db.exec(
        'ALTER TABLE intake_events ADD COLUMN version INTEGER NOT NULL DEFAULT 1',
      )
    }
    if (
      !db
        .prepare(
          "SELECT 1 FROM pragma_table_info('intake_links') WHERE name='link_id'",
        )
        .get()
    ) {
      db.exec(
        'ALTER TABLE intake_links ADD COLUMN link_id TEXT; ALTER TABLE intake_links ADD COLUMN linked_revision INTEGER',
      )
      const set = db.prepare(
        'UPDATE intake_links SET link_id=?,linked_revision=? WHERE ticket=?',
      )
      const rows = db
        .prepare('SELECT ticket FROM intake_links ORDER BY confirmed_at,ticket')
        .all()
      rows.forEach((row, index) => set.run(randomUUID(), index + 1, row.ticket))
    }
    db.exec(
      'CREATE UNIQUE INDEX IF NOT EXISTS intake_identity ON intake_links(link_id); RELEASE intake_schema',
    )
  } catch (error) {
    db.exec('ROLLBACK TO intake_schema; RELEASE intake_schema')
    throw error
  }
}

// A source update and its automatic unlink share one revision. A stale
// confirmation cannot be replayed after either endpoint has changed.
function revision(db: DatabaseSync) {
  return Number(
    db
      .prepare(
        `SELECT max(
          coalesce((SELECT max(linked_revision) FROM intake_links),0),
          coalesce((SELECT max(revision) FROM intake_corrections),0),
          coalesce((SELECT max(revision) FROM intake_changes),0)
        ) AS n`,
      )
      .get()!.n,
  )
}

export function inbox(db: DatabaseSync, actor: Actor): Inbox | null {
  if (actor.role !== 'owner') return null
  if (
    !db
      .prepare(
        "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='intake_events'",
      )
      .get()
  ) {
    return { pending: [], links: [], history: [], changes: [], revision: 0 }
  }
  ensureSchema(db)
  const pending = db
    .prepare(
      `
    SELECT source,id,title,version FROM intake_events e
    WHERE e.title<>'' AND NOT EXISTS (SELECT 1 FROM intake_links WHERE
      (e.source='ticket' AND ticket=e.id) OR (e.source='sop' AND sop=e.id))
    ORDER BY source DESC,id
  `,
    )
    .all() as Inbox['pending']
  const withdrawn = db
    .prepare(
      "SELECT source,id,version FROM intake_events WHERE title='' ORDER BY source DESC,id",
    )
    .all() as NonNullable<Inbox['withdrawn']>
  const links = db
    .prepare(
      'SELECT ticket,sop,link_id AS linkId FROM intake_links ORDER BY ticket',
    )
    .all() as Inbox['links']
  const history = db
    .prepare(
      `SELECT ticket,sop,reason,at FROM (
        SELECT ticket,sop,reason,at,revision FROM intake_corrections
        UNION ALL SELECT ticket,sop,'source_changed',at,revision FROM intake_changes WHERE link_id IS NOT NULL
      ) ORDER BY revision DESC LIMIT 100`,
    )
    .all() as Inbox['history']
  const changes = db
    .prepare(
      'SELECT source,id,before,after,version,at FROM intake_changes ORDER BY revision DESC LIMIT 100',
    )
    .all() as Inbox['changes']
  return {
    pending,
    ...(withdrawn.length ? { withdrawn } : {}),
    links,
    history,
    changes,
    revision: revision(db),
  }
}

// A blank internal title reserves the ID and version of a withdrawal. Never
// accept that sentinel as a public title or infer withdrawal from omission.
function storedRow(value: unknown): Row {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Error('INVALID_INPUT')
  const row = value as Record<string, unknown>
  const { id, version, title } = row
  if (
    typeof id !== 'string' ||
    !id.trim() ||
    typeof version !== 'number' ||
    !Number.isSafeInteger(version) ||
    version < 1
  )
    throw Error('INVALID_INPUT')
  if (Object.hasOwn(row, 'withdrawn')) {
    if (
      row.withdrawn !== true ||
      Object.keys(row).length !== 3 ||
      !Object.hasOwn(row, 'id') ||
      !Object.hasOwn(row, 'version')
    )
      throw Error('INVALID_INPUT')
    return { id, version, title: '' }
  }
  if (typeof title !== 'string' || !title.trim()) throw Error('INVALID_INPUT')
  return { id, version, title }
}

function stage(
  db: DatabaseSync,
  actor: Actor,
  source: Source,
  rows: unknown,
  receipt?: FeedRow[],
): IntakeStats {
  if (!Array.isArray(rows)) throw Error('INVALID_INPUT')
  const stats = { added: 0, updated: 0, unchanged: 0, older: 0 }
  const find = db.prepare(
    'SELECT title,version FROM intake_events WHERE source=? AND id=?',
  )
  const add = db.prepare(
    'INSERT INTO intake_events(source,id,title,version) VALUES(?,?,?,?)',
  )
  const update = db.prepare(
    'UPDATE intake_events SET title=?,version=? WHERE source=? AND id=?',
  )
  const linked = db.prepare(
    source === 'ticket'
      ? 'SELECT * FROM intake_links WHERE ticket=?'
      : 'SELECT * FROM intake_links WHERE sop=?',
  )
  const archive = db.prepare(`
    INSERT INTO intake_changes(revision,source,id,before,after,version,at,actor,
      link_id,ticket,sop,confirmed_by,confirmed_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`)
  const remove = db.prepare('DELETE FROM intake_links WHERE link_id=?')
  let current = revision(db)
  for (const row of rows) {
    const { id, title, version } = storedRow(row)
    const prior = find.get(source, id)
    let outcome: keyof IntakeStats
    let storedVersion = version
    let storedWithdrawn = title === ''
    if (!prior) {
      add.run(source, id, title, version)
      outcome = 'added'
    } else if (version < Number(prior.version)) {
      outcome = 'older'
      storedVersion = Number(prior.version)
      storedWithdrawn = prior.title === ''
    } else if (version === prior.version) {
      if (title !== prior.title) throw Error('CONFLICT')
      outcome = 'unchanged'
    } else {
      const pair = linked.get(id)
      archive.run(
        ++current,
        source,
        id,
        prior.title,
        title,
        version,
        new Date().toISOString(),
        actor.id,
        pair?.link_id ?? null,
        pair?.ticket ?? null,
        pair?.sop ?? null,
        pair?.confirmed_by ?? null,
        pair?.confirmed_at ?? null,
      )
      if (pair) remove.run(pair.link_id)
      update.run(title, version, source, id)
      outcome = 'updated'
    }
    stats[outcome]++
    receipt?.push({
      source,
      id,
      version,
      withdrawn: title === '',
      outcome,
      storedVersion,
      storedWithdrawn,
    })
  }
  if (stats.added) {
    const imported = db
      .prepare('SELECT source,id FROM intake_events')
      .all()
      .filter(
        (event) =>
          !fixtures[event.source as Source].some(([id]) => id === event.id),
      )
    if (imported.length > 200) throw Error('CAPACITY')
  }
  return stats
}

function changePair(
  db: DatabaseSync,
  actor: Actor,
  input: Record<string, unknown>,
) {
  const { ticket, sop, action, linkId, reason } = input
  const expected = input.revision === undefined ? 0 : input.revision
  if (
    typeof ticket !== 'string' ||
    typeof sop !== 'string' ||
    !ticket ||
    !sop ||
    typeof expected !== 'number' ||
    !Number.isSafeInteger(expected) ||
    expected < 0
  )
    throw Error('INVALID_INPUT')
  const current = revision(db)
  if (current !== 0 && input.revision === undefined) throw Error('CONFLICT')
  const prior = db
    .prepare('SELECT * FROM intake_links WHERE ticket=? OR sop=?')
    .get(ticket, sop)
  const same = prior && prior.ticket === ticket && prior.sop === sop
  if (action === 'unlink') {
    if (
      typeof linkId !== 'string' ||
      !linkId ||
      typeof reason !== 'string' ||
      !['wrong_pair', 'duplicate', 'other'].includes(reason)
    )
      throw Error('INVALID_INPUT')
    if (expected !== current || !same || prior.link_id !== linkId)
      throw Error('CONFLICT')
    db.prepare(
      `INSERT INTO intake_corrections
        (revision,link_id,ticket,sop,confirmed_by,confirmed_at,corrected_by,at,reason)
        VALUES(?,?,?,?,?,?,?,?,?)`,
    ).run(
      current + 1,
      linkId,
      ticket,
      sop,
      prior.confirmed_by,
      prior.confirmed_at,
      actor.id,
      new Date().toISOString(),
      reason,
    )
    db.prepare('DELETE FROM intake_links WHERE link_id=?').run(linkId)
    return
  }
  // A lost response may be retried only against that same generation.
  if (
    same &&
    (expected === current || expected === Number(prior.linked_revision) - 1)
  )
    return
  if (expected !== current || prior) throw Error('CONFLICT')
  const staged = db.prepare(
    "SELECT 1 FROM intake_events WHERE source=? AND id=? AND title<>''",
  )
  if (!staged.get('ticket', ticket) || !staged.get('sop', sop))
    throw Error('NOT_FOUND')
  db.prepare(
    'INSERT INTO intake_links(ticket,sop,confirmed_by,confirmed_at,link_id,linked_revision) VALUES(?,?,?,?,?,?)',
  ).run(
    ticket,
    sop,
    actor.id,
    new Date().toISOString(),
    randomUUID(),
    current + 1,
  )
}

export function intake(
  db: DatabaseSync,
  actor: Actor,
  input: Record<string, unknown>,
  receipt?: FeedRow[],
): IntakeStats | void {
  if (actor.role !== 'owner') throw Error('FORBIDDEN')
  const { action, source, reverse, edition = 1 } = input
  let stats: IntakeStats | undefined
  db.exec('SAVEPOINT intake_batch')
  try {
    ensureSchema(db)
    if (action === 'sync' || action === 'import') {
      if (source !== 'ticket' && source !== 'sop') throw Error('INVALID_INPUT')
      if (action === 'import')
        stats = stage(db, actor, source, input.rows, receipt)
      else {
        if (
          (edition !== 1 && edition !== 2) ||
          (reverse !== undefined && typeof reverse !== 'boolean')
        )
          throw Error('INVALID_INPUT')
        const batch = fixtures[source].map(([id, title], index) =>
          index === 0 && edition === 2
            ? { id, title: 'Revised exception approval threshold', version: 2 }
            : { id, title, version: 1 },
        )
        if (reverse) batch.reverse()
        stats = stage(db, actor, source, batch)
      }
    } else if (action === 'link' || action === 'unlink')
      changePair(db, actor, input)
    else throw Error('INVALID_INPUT')
    db.exec('RELEASE intake_batch')
    return stats
  } catch (error) {
    db.exec('ROLLBACK TO intake_batch; RELEASE intake_batch')
    throw error
  }
}
