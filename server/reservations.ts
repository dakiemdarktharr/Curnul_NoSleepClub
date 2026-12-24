import { assignedAuthority, requireAuthority } from './authority.js'
import { requireAvailability } from './availability.js'
import {
  slotMs as halfHour,
  horizonMs as horizon,
} from '../shared/availability.js'
import { requireMember, requireReviewer } from './projectPolicy.js'
import type { DatabaseSync } from 'node:sqlite'
import type { Actor, Item } from '../shared/work'

export type Slot = {
  booking: string
  item: string
  reviewer: string
  start: number
}

function owner(db: DatabaseSync, actor: Actor) {
  return (
    actor.role === 'owner' &&
    !!db
      .prepare(
        "SELECT 1 FROM accounts WHERE id=? AND role='owner' AND enabled=1",
      )
      .get(actor.id)
  )
}

// Existing workspace snapshots acquire the table on the first successful booking.
function initialized(db: DatabaseSync) {
  return !!db
    .prepare(
      "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='review_slots'",
    )
    .get()
}

// Use the same predicate for availability and cleanup. A decision can change
// history without changing the document version, so both counters matter.
function active(db: DatabaseSync) {
  const columns = db
    .prepare("SELECT name FROM pragma_table_info('project_members')")
    .all()
  const override = columns.some((c) => c.name === 'role')
    ? 'coalesce(pm.role,a.role)'
    : 'a.role'
  const inProject = columns.length
    ? `EXISTS (SELECT 1 FROM project_members pm WHERE pm.uid=a.id AND pm.project_id=json_extract(w.data,'$.projectId') AND ${override}='reviewer')`
    : '0'
  return `
  SELECT s.rowid FROM review_slots s
  JOIN work_items w ON w.id=s.item
  JOIN accounts a ON a.id=s.reviewer
  WHERE s.start > ? AND a.enabled=1 AND a.role IN ('member','reviewer')
    AND CASE WHEN coalesce(json_extract(w.data,'$.projectId'),'')='' THEN a.role='reviewer' ELSE ${inProject} END
    AND a.id=json_extract(w.data,'$.assignedReviewer') AND ${assignedAuthority(db, true)}
    AND a.id<>w.author AND json_extract(w.data,'$.state')='pending'
    AND json_extract(w.data,'$.version')=s.version
    AND s.revision=(SELECT COUNT(*) FROM work_history h WHERE h.item=s.item)
`
}
function hasBooking(db: DatabaseSync) {
  return !!db
    .prepare(
      "SELECT 1 FROM pragma_table_info('review_slots') WHERE name='booking'",
    )
    .get()
}
export function reservations(db: DatabaseSync, actor: Actor): Slot[] {
  if (!owner(db, actor) || !initialized(db)) return []
  return db
    .prepare(
      `
    SELECT item,reviewer,start,${hasBooking(db) ? 'booking' : "'legacy'"} AS booking FROM review_slots
    WHERE rowid IN (${active(db)}) ORDER BY start,item
  `,
    )
    .all(Date.now() - halfHour)
    .map((row) => ({
      booking: String(row.booking),
      item: String(row.item),
      reviewer: String(row.reviewer),
      start: Number(row.start),
    }))
}

// Keep booking identifiers and other reviewers' schedules owner-only.
export function assignedSlots(
  db: DatabaseSync,
  actor: Actor,
  items: readonly Item[],
): { item: string; start: number }[] {
  if (actor.role === 'owner' || actor.role === 'viewer') return []
  const visible = new Set(
    items
      .filter((item) => item.assignedReviewer === actor.id)
      .map((item) => item.id),
  )
  if (!visible.size || !initialized(db)) return []
  return db
    .prepare(
      `SELECT item,start FROM review_slots WHERE reviewer=? AND rowid IN (${active(db)}) ORDER BY start,item`,
    )
    .all(actor.id, Date.now() - halfHour)
    .filter((row) => visible.has(String(row.item)))
    .map((row) => ({ item: String(row.item), start: Number(row.start) }))
}

// Call inside the transaction that changes or disables the account. A later
// promotion must not bring back bookings made under an earlier authority.
export function cancelReservations(db: DatabaseSync, userId: string): void {
  if (initialized(db))
    db.prepare('DELETE FROM review_slots WHERE reviewer=?').run(userId)
}

// Called inside access()'s write transaction, after validating the session.
export function reserve(
  db: DatabaseSync,
  actor: Actor,
  input: Record<string, unknown>,
): void {
  if (!owner(db, actor)) throw Error('FORBIDDEN')
  const { action, id, reviewer, start, version, revision } = input
  const now = Date.now()
  if (
    (action !== 'reserve' && action !== 'release') ||
    typeof id !== 'string' ||
    !id ||
    typeof reviewer !== 'string' ||
    !reviewer ||
    typeof start !== 'number' ||
    !Number.isSafeInteger(start) ||
    start % halfHour !== 0 ||
    start > now + horizon ||
    start <= (action === 'release' ? now - halfHour : now) ||
    typeof version !== 'number' ||
    !Number.isSafeInteger(version) ||
    typeof revision !== 'number' ||
    !Number.isSafeInteger(revision)
  )
    throw Error('INVALID_INPUT')

  const item = db
    .prepare(
      `
    SELECT data,author,json_extract(data,'$.projectId') AS project, json_extract(data,'$.assignedReviewer') AS assigned, json_extract(data,'$.state') AS state,
      json_extract(data,'$.version') AS version,
      (SELECT COUNT(*) FROM work_history h WHERE h.item=w.id) AS revision
    FROM work_items w WHERE w.id=?
  `,
    )
    .get(id)
  if (!item) throw Error('NOT_FOUND')
  if (reviewer === item.author) throw Error('SELF_REVIEW')
  if (version !== item.version || revision !== item.revision)
    throw Error('STALE_VERSION')
  if (item.state !== 'pending') throw Error('INVALID_STATE')
  if (reviewer !== item.assigned) throw Error('FORBIDDEN')
  const project = item.project ? String(item.project) : undefined
  requireReviewer(db, reviewer, project, action)
  if (action === 'reserve')
    requireAuthority(
      db,
      reviewer,
      JSON.parse(String(item.data)),
      start + halfHour,
    )
  requireMember(db, String(item.author), project)

  if (initialized(db) && !hasBooking(db))
    db.exec(
      "ALTER TABLE review_slots ADD COLUMN booking TEXT NOT NULL DEFAULT 'legacy'",
    )
  if (action === 'release') {
    if (typeof input.booking !== 'string') throw Error('STALE_VERSION')
    if (
      initialized(db) &&
      db
        .prepare('SELECT 1 FROM review_slots WHERE item=? AND booking<>?')
        .get(id, input.booking)
    )
      throw Error('STALE_VERSION')
    if (initialized(db))
      db.prepare(
        `
      DELETE FROM review_slots WHERE item=? AND reviewer=? AND start=? AND version=? AND revision=?
    `,
      ).run(id, reviewer, start, version, revision)
    return
  }

  // Aligned intervals of fixed duration overlap exactly when their starts match.
  db.exec(`
    CREATE TABLE IF NOT EXISTS review_slots (
      item TEXT NOT NULL REFERENCES work_items(id),
      reviewer TEXT NOT NULL REFERENCES accounts(id),
      start INTEGER NOT NULL,
      version INTEGER NOT NULL,
      revision INTEGER NOT NULL,
      booking TEXT NOT NULL,
      PRIMARY KEY(item),
      UNIQUE(reviewer,start)
    ) STRICT
  `)
  db.prepare(`DELETE FROM review_slots WHERE rowid NOT IN (${active(db)})`).run(
    now - halfHour,
  )
  // An exact retry keeps the existing booking even after availability changes.
  if (
    db
      .prepare(
        'SELECT 1 FROM review_slots WHERE item=? AND reviewer=? AND start=?',
      )
      .get(id, reviewer, start)
  )
    return
  requireAvailability(db, reviewer, start, now, input.manualRevision)
  const inserted = db
    .prepare(
      `
    INSERT INTO review_slots(item,reviewer,start,version,revision,booking)
    VALUES (?,?,?,?,?,lower(hex(randomblob(16)))) ON CONFLICT DO NOTHING
  `,
    )
    .run(id, reviewer, start, version, revision)
  if (!inserted.changes) throw Error('CONFLICT')
}
