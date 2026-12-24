import type { DatabaseSync } from 'node:sqlite'
import type { Actor, Item, WorkRole } from '../shared/work.js'
import type { WorkspaceData } from '../shared/session.js'
import { slotMs, horizonMs } from '../shared/availability.js'
import {
  assignmentConflict,
  isControlled,
  requireAuthority,
} from './authority.js'
import { availability } from './availability.js'
import { requireUnblocked } from './dependencies.js'
import { requireMember, requireReviewer } from './projectPolicy.js'
import { bookedSlots, clearResponse, type Slot } from './reservations.js'
import { pairDeclined } from './pairDeclines.js'

type RecordData = Omit<Item, 'history'>
type Pair = {
  item: string
  version: number
  revision: number
  booking: string
  secondary: string
  cosigned: number
}

export function hasPairs(db: DatabaseSync) {
  return !!db
    .prepare(
      "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='review_pairs'",
    )
    .get()
}

function enabled(db: DatabaseSync, actor: Actor) {
  return !!db
    .prepare('SELECT 1 FROM accounts WHERE id=? AND role=? AND enabled=1')
    .get(actor.id, actor.role)
}

function checkReviewers(
  db: DatabaseSync,
  item: RecordData,
  secondary: string,
  through: number,
) {
  const primary = item.assignedReviewer
  if (!primary || primary === secondary || !isControlled(db, item.projectId))
    throw Error('FORBIDDEN')
  requireMember(db, item.authorId, item.projectId)
  for (const uid of [primary, secondary]) {
    if (assignmentConflict(item, uid)) throw Error('FORBIDDEN')
    requireReviewer(db, uid, item.projectId)
    requireAuthority(db, uid, item, through)
  }
  requireUnblocked(db, item.id)
}

// A requirement survives release, but the second person's capacity and
// approval are usable only with the original, still-authorized reservation.
export function withPairs(
  db: DatabaseSync,
  slots: Slot[],
  activeOnly: boolean,
): Slot[] {
  if (!slots.length || !hasPairs(db)) return slots
  const lookup =
    db.prepare(`SELECT p.secondary,p.revision,s.revision AS held,w.data
    FROM review_pairs p JOIN review_slots s ON s.item=p.item AND s.booking=p.booking AND s.version=p.version
    JOIN work_items w ON w.id=p.item WHERE p.item=? AND p.booking=?`)
  return slots.filter((slot) => {
    const row = lookup.get(slot.item, slot.booking)
    if (!row) return true
    slot.secondary = String(row.secondary)
    if (!activeOnly) return true
    if (row.revision !== row.held) return false
    try {
      checkReviewers(
        db,
        JSON.parse(String(row.data)),
        slot.secondary,
        slot.start + slotMs,
      )
      return true
    } catch (error) {
      if (
        error instanceof Error &&
        ['FORBIDDEN', 'DEPENDENCY_BLOCKED'].includes(error.message)
      )
        return false
      throw error
    }
  })
}

// Reservation writes run after the service reconciles inactive holds. Match
// the live booking, never a mandate left over from a previous appointment.
export function secondaryBusy(
  db: DatabaseSync,
  reviewer: string,
  start: number,
) {
  return (
    hasPairs(db) &&
    !!db
      .prepare(
        `SELECT 1 FROM review_pairs p
    JOIN review_slots s ON s.item=p.item AND s.version=p.version
    AND s.revision=p.revision AND s.booking=p.booking
    WHERE p.secondary=? AND s.start=? LIMIT 1`,
      )
      .get(reviewer, start)
  )
}

// Called after reserving the primary, in the same write transaction.
export function reservePair(
  db: DatabaseSync,
  owner: Actor,
  input: { id: string; reviewer: string; start: number; booking: string },
) {
  if (owner.role !== 'owner' || !enabled(db, owner)) throw Error('FORBIDDEN')
  const { id, reviewer, start, booking } = input
  const now = Date.now()
  if (
    typeof id !== 'string' ||
    !id ||
    typeof reviewer !== 'string' ||
    !reviewer ||
    typeof booking !== 'string' ||
    !/^[0-9a-f]{32}$/.test(booking) ||
    !Number.isSafeInteger(start) ||
    start % slotMs ||
    start <= now ||
    start > now + horizonMs
  )
    throw Error('INVALID_INPUT')
  const [slot] = bookedSlots(db, true, id)
  if (!slot || slot.booking !== booking || slot.start !== start)
    throw Error('STALE_VERSION')
  if (slot.secondary) {
    if (slot.secondary !== reviewer) throw Error('CONFLICT')
    return
  }
  const row = db
    .prepare(
      `SELECT w.data, s.version, s.revision FROM review_slots s
    JOIN work_items w ON w.id=s.item WHERE s.item=? AND s.booking=?`,
    )
    .get(id, booking)!
  const item: RecordData = JSON.parse(String(row.data))
  checkReviewers(db, item, reviewer, start + slotMs)
  if (
    pairDeclined(db, id, item.version, reviewer, start) ||
    db
      .prepare('SELECT 1 FROM review_slots WHERE reviewer=? AND start=?')
      .get(reviewer, start) ||
    secondaryBusy(db, reviewer, start)
  )
    throw Error('CONFLICT')
  const declared = availability(db, owner)
  for (const uid of [slot.reviewer, reviewer])
    if (
      !declared.some(
        (r) => r.uid === uid && !r.manual && r.starts.includes(start),
      )
    )
      throw Error('CONFLICT')
  db.exec(`CREATE TABLE IF NOT EXISTS review_pairs(
    item TEXT NOT NULL, version INTEGER NOT NULL, booking TEXT NOT NULL,
    revision INTEGER NOT NULL, secondary TEXT NOT NULL,
    cosigned INTEGER NOT NULL CHECK(cosigned IN (0,1)),
    PRIMARY KEY(item,version)
  ) STRICT`)
  db.prepare(
    `INSERT INTO review_pairs(item,version,booking,revision,secondary,cosigned)
    VALUES(?,?,?,?,?,0) ON CONFLICT(item,version) DO UPDATE SET
    booking=excluded.booking, revision=excluded.revision, secondary=excluded.secondary, cosigned=0`,
  ).run(id, row.version, booking, row.revision, reviewer)
}

export function cancelPairAuthority(
  db: DatabaseSync,
  project: string,
  uid: string,
  role: WorkRole,
) {
  if (!hasPairs(db)) return
  db.prepare(
    `DELETE FROM review_slots WHERE booking IN (
    SELECT p.booking FROM review_pairs p JOIN work_items w ON w.id=p.item
    WHERE p.secondary=? AND json_extract(w.data,'$.projectId')=? AND w.contribution_role=?
  )`,
  ).run(uid, project, role)
}

function pair(db: DatabaseSync, id: string) {
  if (!hasPairs(db)) return
  return db
    .prepare(
      `SELECT p.* FROM review_pairs p JOIN work_items w ON w.id=p.item
    WHERE p.item=? AND p.version=json_extract(w.data,'$.version')`,
    )
    .get(id) as Pair | undefined
}

export function pairRequired(db: DatabaseSync, id: string) {
  return !!pair(db, id)
}

function current(db: DatabaseSync, p: Pair) {
  return bookedSlots(db, true, p.item).find(
    (s) =>
      s.item === p.item &&
      s.booking === p.booking &&
      s.secondary === p.secondary,
  )
}

export function requireCosign(
  db: DatabaseSync,
  item: RecordData,
  uid: string,
  booking: unknown,
  revision: unknown,
) {
  const p = pair(db, item.id)
  if (!p) return
  if (!p.cosigned || item.assignedReviewer !== uid || !current(db, p))
    throw Error('INVALID_STATE')
  if (
    booking !== p.booking ||
    (revision !== undefined && revision !== p.revision)
  )
    throw Error('STALE_VERSION')
}

function secondaryAction(
  db: DatabaseSync,
  actor: Actor,
  input: Record<string, unknown>,
  action: 'cosign' | 'declinePair',
) {
  if (
    (actor.role !== 'reviewer' && actor.role !== 'member') ||
    !enabled(db, actor)
  )
    throw Error('FORBIDDEN')
  const { id, booking } = input
  if (
    input.action !== action ||
    typeof id !== 'string' ||
    !id ||
    typeof booking !== 'string' ||
    !booking ||
    Object.keys(input).some(
      (k) => !['action', 'actorId', 'sessionTag', 'id', 'booking'].includes(k),
    )
  )
    throw Error('INVALID_INPUT')
  const p = pair(db, id)
  if (!p || p.secondary !== actor.id) throw Error('FORBIDDEN')
  const slot = booking === p.booking ? current(db, p) : undefined
  if (!slot) throw Error('STALE_VERSION')
  if (p.cosigned) throw Error('INVALID_STATE')
  return { p, slot }
}

export function cosign(
  db: DatabaseSync,
  actor: Actor,
  input: Record<string, unknown>,
) {
  const { p } = secondaryAction(db, actor, input, 'cosign')
  db.prepare(
    'UPDATE review_pairs SET cosigned=1 WHERE item=? AND version=? AND booking=?',
  ).run(p.item, p.version, p.booking)
}

// The caller holds the workspace write transaction through notice and audit
// creation. Preserve review_pairs so this version still requires two people.
export function declinePair(
  db: DatabaseSync,
  actor: Actor,
  input: Record<string, unknown>,
) {
  const { p, slot } = secondaryAction(db, actor, input, 'declinePair')
  const now = Date.now()
  if (slot.start <= now) throw Error('INVALID_STATE')
  db.exec(`CREATE TABLE IF NOT EXISTS review_pair_declines(
    item TEXT NOT NULL, version INTEGER NOT NULL, reviewer TEXT NOT NULL,
    start INTEGER NOT NULL, PRIMARY KEY(item,version,reviewer,start)
  ) STRICT`)
  db.prepare(
    `DELETE FROM review_pair_declines WHERE start<=? OR NOT EXISTS(
    SELECT 1 FROM work_items w WHERE w.id=review_pair_declines.item
    AND json_extract(w.data,'$.version')=review_pair_declines.version)`,
  ).run(now)
  db.prepare(
    'INSERT INTO review_pair_declines(item,version,reviewer,start) VALUES(?,?,?,?)',
  ).run(p.item, p.version, actor.id, slot.start)
  const removed = db
    .prepare('DELETE FROM review_slots WHERE item=? AND booking=?')
    .run(p.item, p.booking)
  if (!removed.changes) throw Error('STALE_VERSION')
  clearResponse(db, p.item)
}

export function pairView(
  db: DatabaseSync,
  actor: Actor,
): Pick<WorkspaceData, 'pairs' | 'cosignTasks'> {
  if (actor.role === 'viewer' || !hasPairs(db) || !enabled(db, actor)) return {}
  const owner = actor.role === 'owner'
  const pairs: NonNullable<WorkspaceData['pairs']> = []
  const cosignTasks: NonNullable<WorkspaceData['cosignTasks']> = []
  const slots = new Map(
    bookedSlots(db, true)
      .filter((s) => s.secondary)
      .map((s) => [s.item, s]),
  )
  for (const row of db
    .prepare(
      `SELECT p.item,p.booking,p.secondary,p.cosigned,w.data
    FROM review_pairs p JOIN work_items w ON w.id=p.item
    WHERE p.version=json_extract(w.data,'$.version') AND json_extract(w.data,'$.state')='pending'
    AND (?=1 OR p.secondary=? OR json_extract(w.data,'$.assignedReviewer')=?)
    ORDER BY p.item`,
    )
    .iterate(Number(owner), actor.id, actor.id)) {
    const item: RecordData = JSON.parse(String(row.data))
    const slot = slots.get(item.id)
    const cosigned = !!slot && row.cosigned === 1
    if (owner || item.assignedReviewer === actor.id) {
      if (!owner && !slot) {
        try {
          requireReviewer(db, actor.id, item.projectId)
          requireAuthority(db, actor.id, item)
          requireMember(db, item.authorId, item.projectId)
        } catch (error) {
          if (error instanceof Error && error.message === 'FORBIDDEN') continue
          throw error
        }
      }
      pairs.push({
        item: item.id,
        cosigned,
        ...(slot && { booking: slot.booking }),
        ...(owner && slot && { secondary: slot.secondary, start: slot.start }),
      })
    } else if (slot && slot.secondary === actor.id) {
      const { id, title, evidence, source, role, version } = item
      cosignTasks.push({
        id,
        title,
        evidence,
        source,
        role,
        version,
        amount: item.amount!,
        booking: slot.booking,
        start: slot.start,
        validUntil: slot.start + slotMs,
        cosigned,
      })
    }
  }
  return {
    ...(pairs.length && { pairs }),
    ...(cosignTasks.length && { cosignTasks }),
  }
}
