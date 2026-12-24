import type { DatabaseSync } from 'node:sqlite'
import {
  slotMs,
  horizonMs,
  maxSlots,
  fresh,
  permits,
} from '../shared/availability.js'
import type { ReviewAvailability } from '../shared/session.js'
import type { Actor } from '../shared/work.js'
import { sessionAllowed } from './federation.js'

function initialized(db: DatabaseSync) {
  return !!db
    .prepare(
      "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='review_availability'",
    )
    .get()
}

function decode(row: Record<string, unknown>): ReviewAvailability {
  return {
    uid: String(row.uid),
    revision: Number(row.revision),
    checkedAt: Number(row.checked_at),
    starts: JSON.parse(String(row.starts)),
  }
}

// The caller has authenticated the session. A project assignment isn't needed
// to declare times, and losing a project doesn't reset the account's choice.
export function availability(
  db: DatabaseSync,
  actor: Actor,
): ReviewAvailability[] {
  if (actor.role === 'viewer' || !initialized(db)) return []
  const now = Date.now()
  const rows = db
    .prepare(
      `SELECT v.*, a.id, a.name, a.role FROM review_availability v
       JOIN accounts a ON a.id=v.uid
       WHERE a.enabled=1 AND a.role IN ('member','reviewer')
         AND (v.uid=? OR EXISTS (
           SELECT 1 FROM accounts WHERE id=? AND enabled=1 AND role='owner'
         ))
       ORDER BY a.rowid`,
    )
    .all(actor.id, actor.role === 'owner' ? actor.id : null)
  return rows
    .filter((row) =>
      sessionAllowed(db, {
        id: String(row.id),
        name: String(row.name),
        role: row.role as Actor['role'],
      }),
    )
    .map((row) => {
      const declaration = decode(row)
      // Retain stale rows to distinguish an expired confirmation from an
      // account that still schedules manually. Only the declarer can renew.
      declaration.starts =
        actor.role === 'owner' && !fresh(declaration.checkedAt, now)
          ? []
          : declaration.starts.filter((start) => start > now)
      return declaration
    })
}

const fields = new Set([
  'action',
  'actorId',
  'sessionTag',
  'revision',
  'starts',
])

export function setAvailability(
  db: DatabaseSync,
  actor: Actor,
  input: Record<string, unknown>,
) {
  if (
    (actor.role !== 'member' && actor.role !== 'reviewer') ||
    !db
      .prepare('SELECT 1 FROM accounts WHERE id=? AND role=? AND enabled=1')
      .get(actor.id, actor.role) ||
    !sessionAllowed(db, actor)
  )
    throw Error('FORBIDDEN')
  const { revision, starts } = input
  if (
    input.action !== 'setAvailability' ||
    Object.keys(input).some((key) => !fields.has(key)) ||
    typeof revision !== 'number' ||
    !Number.isSafeInteger(revision) ||
    revision < 0 ||
    !Array.isArray(starts) ||
    starts.length > maxSlots ||
    new Set(starts).size !== starts.length
  )
    throw Error('INVALID_INPUT')
  const now = Date.now()
  for (const start of starts) {
    if (
      !Number.isSafeInteger(start) ||
      start % slotMs !== 0 ||
      start <= now ||
      start > now + horizonMs
    )
      throw Error('INVALID_INPUT')
  }

  // Always retain the row, even for an empty list. Absence is reserved for
  // accounts that have never opted in and still use manual scheduling.
  db.exec(`CREATE TABLE IF NOT EXISTS review_availability (
    uid TEXT PRIMARY KEY, revision INTEGER NOT NULL,
    checked_at INTEGER NOT NULL, starts TEXT NOT NULL
  ) STRICT`)
  const sorted = JSON.stringify([...starts].sort((a, b) => a - b))
  const result =
    revision === 0
      ? db
          .prepare(
            'INSERT INTO review_availability(uid,revision,checked_at,starts) VALUES(?,1,?,?) ON CONFLICT(uid) DO NOTHING',
          )
          .run(actor.id, now, sorted)
      : db
          .prepare(
            'UPDATE review_availability SET revision=revision+1, checked_at=?, starts=? WHERE uid=? AND revision=?',
          )
          .run(now, sorted, actor.id, revision)
  if (!result.changes) throw Error('STALE_VERSION')
  return revision + 1
}

export function requireAvailability(
  db: DatabaseSync,
  uid: string,
  start: number,
  now: number,
) {
  if (!initialized(db)) return
  const row = db
    .prepare('SELECT * FROM review_availability WHERE uid=?')
    .get(uid)
  if (row && !permits(decode(row), start, now)) throw Error('CONFLICT')
}
