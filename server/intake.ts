import type { DatabaseSync } from 'node:sqlite'
import type { Actor } from '../shared/work.js'

export type Inbox = {
  pending: { source: 'ticket' | 'sop'; id: string; title: string }[]
  links: { ticket: string; sop: string }[]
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

export function inbox(db: DatabaseSync, actor: Actor): Inbox | null {
  if (actor.role !== 'owner') return null
  if (
    !db
      .prepare(
        "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='intake_events'",
      )
      .get()
  ) {
    return { pending: [], links: [] }
  }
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
    .prepare('SELECT ticket,sop FROM intake_links ORDER BY ticket')
    .all() as Inbox['links']
  return { pending, links }
}

export function intake(
  db: DatabaseSync,
  actor: Actor,
  input: Record<string, unknown>,
): void {
  if (actor.role !== 'owner') throw Error('FORBIDDEN')
  const { action, source, reverse, ticket, sop } = input
  db.exec('SAVEPOINT intake_batch')
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS intake_events (
        source TEXT NOT NULL CHECK(source IN ('ticket','sop')),
        id TEXT NOT NULL, title TEXT NOT NULL, PRIMARY KEY(source,id)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS intake_links (
        ticket TEXT PRIMARY KEY, sop TEXT NOT NULL UNIQUE,
        confirmed_by TEXT NOT NULL, confirmed_at TEXT NOT NULL
      ) STRICT;
    `)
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
    } else if (action === 'link') {
      if (
        typeof ticket !== 'string' ||
        typeof sop !== 'string' ||
        !ticket ||
        !sop
      )
        throw Error('INVALID_INPUT')
      const staged = db.prepare(
        'SELECT 1 FROM intake_events WHERE source=? AND id=?',
      )
      if (!staged.get('ticket', ticket) || !staged.get('sop', sop))
        throw Error('NOT_FOUND')
      const prior = db
        .prepare('SELECT ticket,sop FROM intake_links WHERE ticket=? OR sop=?')
        .get(ticket, sop)
      if (!prior) {
        db.prepare(
          'INSERT INTO intake_links(ticket,sop,confirmed_by,confirmed_at) VALUES(?,?,?,?)',
        ).run(ticket, sop, actor.id, new Date().toISOString())
      } else if (prior.ticket !== ticket || prior.sop !== sop)
        throw Error('CONFLICT')
    } else throw Error('INVALID_INPUT')
    db.exec('RELEASE intake_batch')
  } catch (error) {
    db.exec('ROLLBACK TO intake_batch; RELEASE intake_batch')
    throw error
  }
}
