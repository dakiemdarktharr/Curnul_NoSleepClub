import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { Actor } from '../shared/work.js'

export type Inbox = {
  pending: { source: 'ticket' | 'sop'; id: string; title: string }[]
  links: { ticket: string; sop: string; linkId: string }[]
  history: {
    ticket: string
    sop: string
    reason: 'wrong_pair' | 'duplicate' | 'other'
    at: string
  }[]
  revision: number
}

// These are the only two readers. Client requests select a fixture, never a URL.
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
        id TEXT NOT NULL, title TEXT NOT NULL, PRIMARY KEY(source,id)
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
    `)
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

// Each active pair records one link, each archived pair a link and its unlink.
function revision(db: DatabaseSync) {
  return Number(
    db
      .prepare(
        'SELECT (SELECT COUNT(*) FROM intake_links)+2*(SELECT COUNT(*) FROM intake_corrections) AS n',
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
    return { pending: [], links: [], history: [], revision: 0 }
  }
  ensureSchema(db)
  const pending = db
    .prepare(
      `
    SELECT source,id,title FROM intake_events e
    WHERE NOT EXISTS (SELECT 1 FROM intake_links WHERE
      (e.source='ticket' AND ticket=e.id) OR (e.source='sop' AND sop=e.id))
    ORDER BY source DESC,id
  `,
    )
    .all() as Inbox['pending']
  const links = db
    .prepare(
      'SELECT ticket,sop,link_id AS linkId FROM intake_links ORDER BY ticket',
    )
    .all() as Inbox['links']
  const history = db
    .prepare(
      'SELECT ticket,sop,reason,at FROM intake_corrections ORDER BY revision DESC',
    )
    .all() as Inbox['history']
  return { pending, links, history, revision: revision(db) }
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
    'SELECT 1 FROM intake_events WHERE source=? AND id=?',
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
): void {
  if (actor.role !== 'owner') throw Error('FORBIDDEN')
  const { action, source, reverse } = input
  db.exec('SAVEPOINT intake_batch')
  try {
    ensureSchema(db)
    if (action === 'sync') {
      if (
        (source !== 'ticket' && source !== 'sop') ||
        (reverse !== undefined && typeof reverse !== 'boolean')
      ) {
        throw Error('INVALID_INPUT')
      }
      const batch = [...fixtures[source]]
      if (reverse) batch.reverse()
      const insert = db.prepare(
        'INSERT INTO intake_events(source,id,title) VALUES(?,?,?) ON CONFLICT(source,id) DO NOTHING',
      )
      for (const [id, title] of batch) insert.run(source, id, title)
    } else if (action === 'link' || action === 'unlink')
      changePair(db, actor, input)
    else throw Error('INVALID_INPUT')
    db.exec('RELEASE intake_batch')
  } catch (error) {
    db.exec('ROLLBACK TO intake_batch; RELEASE intake_batch')
    throw error
  }
}
