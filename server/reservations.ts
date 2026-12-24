import { assignedAuthority, requireAuthority } from './authority.js'
import { requireAvailability } from './availability.js'
import { pairDeclined } from './pairDeclines.js'
import { blockedItems, requireUnblocked } from './dependencies.js'
import {
  hasPairs,
  pairRequired,
  secondaryBusy,
  withPairs,
} from './pairedReview.js'
import {
  slotMs as halfHour,
  horizonMs as horizon,
} from '../shared/availability.js'
import { requireMember, requireReviewer } from './projectPolicy.js'
import type { DatabaseSync } from 'node:sqlite'
import type { Actor, Item } from '../shared/work'
import type { SlotReply } from '../shared/session'

export type Slot = {
  booking: string
  secondary?: string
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
function active(
  db: DatabaseSync,
  source:
    'review_slots' | 'review_responses' | 'review_declines' = 'review_slots',
) {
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
  SELECT s.rowid FROM ${source} s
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
  return bookedSlots(db, true)
}

// Internal transaction snapshot only. A raw hold may have lost access since
// the previous request. It remains the source of its one cancellation notice.
export function bookedSlots(
  db: DatabaseSync,
  activeOnly: boolean,
  item?: string,
): Slot[] {
  if (!initialized(db)) return []
  const where = item === undefined ? '' : 'AND item=?'
  const slots = db
    .prepare(
      `
    SELECT item,reviewer,start,${hasBooking(db) ? 'booking' : "'legacy'"} AS booking FROM review_slots
    WHERE ${activeOnly ? `rowid IN (${active(db)})` : 'start > ?'} ${where} ORDER BY start,item
  `,
    )
    .all(Date.now() - halfHour, ...(item === undefined ? [] : [item]))
    .map((row) => ({
      booking: String(row.booking),
      item: String(row.item),
      reviewer: String(row.reviewer),
      start: Number(row.start),
    }))
  return withPairs(db, slots, activeOnly)
}

// Keep this legacy projection independent of reply capabilities.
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
  if (hasPairs(db))
    db.prepare(
      'DELETE FROM review_slots WHERE booking IN (SELECT booking FROM review_pairs WHERE secondary=?)',
    ).run(userId)
  if (initialized(db))
    db.prepare('DELETE FROM review_slots WHERE reviewer=?').run(userId)
  if (hasResponses(db))
    db.prepare('DELETE FROM review_responses WHERE reviewer=?').run(userId)
  if (hasDeclines(db))
    db.prepare('DELETE FROM review_declines WHERE reviewer=?').run(userId)
}

function hasResponses(db: DatabaseSync) {
  return !!db
    .prepare(
      "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='review_responses'",
    )
    .get()
}

export function clearResponse(db: DatabaseSync, id: string) {
  if (hasResponses(db))
    db.prepare('DELETE FROM review_responses WHERE item=?').run(id)
}

function hasDeclines(db: DatabaseSync) {
  return !!db
    .prepare(
      "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='review_declines'",
    )
    .get()
}

// Dependency edits advance history once while leaving the assignment intact.
// A decline releases its own hold, so it must survive even without a booking.
export function carryDependencyDeclines(
  db: DatabaseSync,
  id: string,
  reviewer: string,
  version: number,
  revision: number,
) {
  const match = 'item=? AND reviewer=? AND version=? AND revision=? AND start>?'
  const args = [id, reviewer, version, revision, Date.now()]
  if (hasDeclines(db))
    db.prepare(
      `UPDATE review_declines SET revision=revision+1 WHERE ${match}`,
    ).run(...args)
  // Older workspaces store only the latest reply, with no decline table.
  if (hasResponses(db))
    db.prepare(
      `UPDATE review_responses SET revision=revision+1 WHERE status='declined' AND ${match}`,
    ).run(...args)
}

export function releaseDependencyHold(db: DatabaseSync, id: string) {
  const hold = db
    .prepare(
      'DELETE FROM review_slots WHERE item=? RETURNING reviewer,version,revision',
    )
    .get(id)
  if (!hold) throw Error('STALE_VERSION')
  if (hasResponses(db))
    db.prepare(
      "DELETE FROM review_responses WHERE item=? AND status='accepted'",
    ).run(id)
  carryDependencyDeclines(
    db,
    id,
    String(hold.reviewer),
    Number(hold.version),
    Number(hold.revision),
  )
}

// Run after reopening verified descendants, including during legacy repair.
// Even a temporarily suspended reviewer must not regain a blocked booking.
export function blockedHolds(db: DatabaseSync): string[] {
  if (!initialized(db)) return []
  const blocked = blockedItems(db)
  if (!blocked) return []
  return db
    .prepare(
      `
    SELECT s.item FROM review_slots s JOIN work_items w ON w.id=s.item
    WHERE s.start>? AND s.item IN (${blocked})
      AND json_extract(w.data,'$.state')='pending'
      AND json_extract(w.data,'$.assignedReviewer')=s.reviewer
      AND json_extract(w.data,'$.version')=s.version
      AND s.revision=(SELECT count(*) FROM work_history h WHERE h.item=s.item)
  `,
    )
    .all(Date.now() - halfHour)
    .map((row) => String(row.item))
}

// A new hold replaces the latest reply, but must not revive an earlier
// declined time. Retain only future times under the same assignment.
function pruneDeclines(db: DatabaseSync, now: number) {
  if (!hasDeclines(db)) {
    if (!hasResponses(db)) return false
    db.exec(`CREATE TABLE review_declines (
      item TEXT NOT NULL, reviewer TEXT NOT NULL, start INTEGER NOT NULL,
      version INTEGER NOT NULL, revision INTEGER NOT NULL,
      PRIMARY KEY(item,start)
    ) STRICT;
    INSERT INTO review_declines(item,reviewer,start,version,revision)
    SELECT item,reviewer,start,version,revision FROM review_responses WHERE status='declined'`)
  }
  db.prepare(
    `DELETE FROM review_declines WHERE rowid NOT IN (${active(db, 'review_declines')})`,
  ).run(now)
  return true
}

export function declinedSlots(
  db: DatabaseSync,
  actor: Actor,
  items: readonly Item[],
  suspended: readonly string[],
): { item: string; start: number }[] {
  if (!owner(db, actor)) return []
  const source = hasDeclines(db) ? 'review_declines' : 'review_responses'
  if (source === 'review_responses' && !hasResponses(db)) return []
  const visible = new Set(
    items
      .filter(
        (item) =>
          item.assignedReviewer && !suspended.includes(item.assignedReviewer),
      )
      .map((item) => item.id),
  )
  return db
    .prepare(
      `
    SELECT item,start FROM ${source} WHERE rowid IN (${active(db, source)})
    ${source === 'review_responses' ? "AND status='declined'" : ''}
    ORDER BY start,item`,
    )
    .all(Date.now())
    .filter((row) => visible.has(String(row.item)))
    .map((row) => ({ item: String(row.item), start: Number(row.start) }))
}

// Declines outlive the released hold, but use the same assignment, history
// and authority checks. Pending is implicit on older and newly booked holds.
export function slotReplies(
  db: DatabaseSync,
  actor: Actor,
  items: readonly Item[],
  suspended: readonly string[] = [],
): SlotReply[] {
  if (actor.role === 'viewer' || !hasBooking(db)) return []
  const admin = owner(db, actor)
  const visible = new Set(
    items
      .filter(
        (item) =>
          (admin || item.assignedReviewer === actor.id) &&
          item.assignedReviewer &&
          !suspended.includes(item.assignedReviewer),
      )
      .map((item) => item.id),
  )
  if (!visible.size) return []
  const responses = hasResponses(db)
  const accepted = responses
    ? `EXISTS(
    SELECT 1 FROM review_responses r WHERE r.item=b.item AND r.booking=b.booking
    AND r.status='accepted')`
    : '0'
  const declined = responses
    ? `UNION ALL
    SELECT item, booking, start, status FROM review_responses
    WHERE status='declined' AND rowid IN (${active(db, 'review_responses')})`
    : ''
  const now = Date.now()
  return db
    .prepare(
      `
    SELECT item, booking, start, CASE WHEN ${accepted} THEN 'accepted' ELSE 'pending' END AS status
    FROM review_slots b WHERE booking<>'legacy' AND rowid IN (${active(db)})
    ${declined} ORDER BY start, item
  `,
    )
    .all(...(responses ? [now, now] : [now]))
    .filter((row) => visible.has(String(row.item)))
    .map((row) => ({
      item: String(row.item),
      booking: String(row.booking),
      start: Number(row.start),
      status: row.status as SlotReply['status'],
    }))
}

const replyFields = new Set([
  'action',
  'actorId',
  'sessionTag',
  'id',
  'booking',
  'response',
  'expected',
])

// Called under the authenticated workspace write transaction. The generated
// booking id separates identical holds across release and rebooking.
export function replySlot(
  db: DatabaseSync,
  actor: Actor,
  input: Record<string, unknown>,
) {
  if (actor.role !== 'member' && actor.role !== 'reviewer')
    throw Error('FORBIDDEN')
  const { id, booking, response, expected } = input
  if (
    input.action !== 'replySlot' ||
    Object.keys(input).some((key) => !replyFields.has(key)) ||
    typeof id !== 'string' ||
    !id ||
    typeof booking !== 'string' ||
    !booking ||
    (response !== 'accepted' && response !== 'declined') ||
    (expected !== 'pending' && expected !== 'accepted')
  )
    throw Error('INVALID_INPUT')
  const current = db
    .prepare(
      `
    SELECT data, author FROM work_items WHERE id=? AND author<>?
      AND json_extract(data,'$.assignedReviewer')=?`,
    )
    .get(id, actor.id, actor.id)
  if (!current) throw Error('FORBIDDEN')
  const item: Omit<Item, 'history'> = JSON.parse(String(current.data))
  requireReviewer(db, actor.id, item.projectId)
  requireMember(db, String(current.author), item.projectId)
  const hold =
    hasBooking(db) && booking !== 'legacy'
      ? db
          .prepare(
            'SELECT start FROM review_slots WHERE item=? AND reviewer=? AND booking=?',
          )
          .get(id, actor.id, booking)
      : undefined
  // Check authority before distinguishing a missing booking from a live one.
  requireAuthority(db, actor.id, item, hold ? Number(hold.start) + halfHour : 0)
  if (item.state === 'pending' && response === 'accepted')
    requireUnblocked(db, id)
  if (!hold) throw Error('STALE_VERSION')
  if (Number(hold.start) <= Date.now()) throw Error('INVALID_STATE')
  const accepted =
    hasResponses(db) &&
    db
      .prepare(
        "SELECT 1 FROM review_responses WHERE item=? AND booking=? AND status='accepted'",
      )
      .get(id, booking)
  if (expected !== (accepted ? 'accepted' : 'pending'))
    throw Error('STALE_VERSION')
  if (response === expected) throw Error('INVALID_STATE')

  db.exec(`CREATE TABLE IF NOT EXISTS review_responses (
    item TEXT PRIMARY KEY, booking TEXT NOT NULL, reviewer TEXT NOT NULL,
    start INTEGER NOT NULL, version INTEGER NOT NULL, revision INTEGER NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('accepted','declined'))
  ) STRICT`)
  pruneDeclines(db, Date.now())
  const saved = db
    .prepare(
      `
    INSERT OR REPLACE INTO review_responses(item,booking,reviewer,start,version,revision,status)
    SELECT item,booking,reviewer,start,version,revision,? FROM review_slots
    WHERE item=? AND booking=? AND rowid IN (${active(db)})
  `,
    )
    .run(response, id, booking, Date.now())
  if (!saved.changes) throw Error('STALE_VERSION')
  if (response === 'declined') {
    db.prepare(
      `INSERT INTO review_declines(item,reviewer,start,version,revision)
      SELECT item,reviewer,start,version,revision FROM review_responses WHERE item=?`,
    ).run(id)
    db.prepare('DELETE FROM review_slots WHERE item=? AND booking=?').run(
      id,
      booking,
    )
  }
}

// Called inside access()'s write transaction, after validating the session.
export function reserve(
  db: DatabaseSync,
  actor: Actor,
  input: Record<string, unknown>,
  pairing = false,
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
  // Owner retries may still carry the revision before automatic release.
  if (
    action === 'reserve' &&
    item.state === 'pending' &&
    version === item.version &&
    reviewer === item.assigned
  )
    requireUnblocked(db, id)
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
  const declines = pruneDeclines(db, now)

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
    if (initialized(db)) {
      const released = db
        .prepare(
          `
      DELETE FROM review_slots WHERE item=? AND reviewer=? AND start=? AND version=? AND revision=?
    `,
        )
        .run(id, reviewer, start, version, revision)
      if (released.changes) clearResponse(db, id)
    }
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
  // Only the transactional paired scheduler may create a new hold for this
  // version. Do not infer this privilege from any field on the request.
  if (pairDeclined(db, id, version, reviewer, start)) throw Error('CONFLICT')
  if (!pairing && pairRequired(db, id)) throw Error('INVALID_STATE')
  requireAvailability(db, reviewer, start, now, input.manualRevision)
  if (secondaryBusy(db, reviewer, start)) throw Error('CONFLICT')
  // A delayed retry of the original reservation must not undo a decline.
  if (
    declines &&
    db
      .prepare(
        `SELECT 1 FROM review_declines
      WHERE item=? AND reviewer=? AND start=? AND version=? AND revision=?`,
      )
      .get(id, reviewer, start, version, revision)
  )
    throw Error('CONFLICT')
  const inserted = db
    .prepare(
      `
    INSERT INTO review_slots(item,reviewer,start,version,revision,booking)
    VALUES (?,?,?,?,?,lower(hex(randomblob(16)))) ON CONFLICT DO NOTHING
  `,
    )
    .run(id, reviewer, start, version, revision)
  if (!inserted.changes) throw Error('CONFLICT')
  clearResponse(db, id)
}
