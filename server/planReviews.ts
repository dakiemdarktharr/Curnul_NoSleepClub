import type { DatabaseSync } from 'node:sqlite'
import type { Actor } from '../shared/work.js'
import { assignReviewer } from './scope.js'
import { requireUnblocked } from './dependencies.js'
import { reservations, reserve } from './reservations.js'

type Entry = {
  id: string
  reviewer: string
  start: number
  version: number
  revision: number
  manualRevision?: unknown
}

function parse(entries: unknown): Entry[] {
  if (!Array.isArray(entries) || !entries.length || entries.length > 12)
    throw Error('INVALID_INPUT')
  const ids = new Set<string>()
  const result: Entry[] = []
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry))
      throw Error('INVALID_INPUT')
    const { id, reviewer, start, version, revision } = entry
    if (
      typeof id !== 'string' ||
      !id ||
      ids.has(id) ||
      typeof reviewer !== 'string' ||
      !reviewer ||
      !Number.isSafeInteger(start) ||
      (result.length > 0 && result[0].start !== start) ||
      !Number.isSafeInteger(version) ||
      !Number.isSafeInteger(revision)
    )
      throw Error('INVALID_INPUT')
    ids.add(id)
    result.push({
      id,
      reviewer,
      start,
      version,
      revision,
      ...(entry.manualRevision !== undefined && {
        manualRevision: entry.manualRevision,
      }),
    })
  }
  return result
}

// The service keeps these changes and its audit log in the same outer transaction.
export function planReviews(
  db: DatabaseSync,
  actor: Actor,
  input: Record<string, unknown>,
): Entry[] {
  db.exec('SAVEPOINT plan_reviews')
  try {
    if (
      actor.role !== 'owner' ||
      !db
        .prepare(
          "SELECT 1 FROM accounts WHERE id=? AND role='owner' AND enabled=1",
        )
        .get(actor.id)
    )
      throw Error('FORBIDDEN')
    if (input.action !== 'planReviews') throw Error('INVALID_INPUT')
    const entries = parse(input.entries)
    const booked = new Set(reservations(db, actor).map((slot) => slot.item))
    const lookup =
      db.prepare(`SELECT json_extract(data,'$.assignedReviewer') AS assigned,
      json_extract(data,'$.state') AS state, json_extract(data,'$.version') AS version,
      (SELECT COUNT(*) FROM work_history h WHERE h.item=w.id) AS revision
      FROM work_items w WHERE w.id=?`)
    for (const entry of entries) {
      const current = lookup.get(entry.id)
      if (!current) throw Error('NOT_FOUND')
      // A repeated plan can still refer to the revision before assignment
      // and automatic release. Report the blocker before attempting any edit.
      if (current.state === 'pending' && entry.version === current.version)
        requireUnblocked(db, entry.id)
      if (
        entry.version !== current.version ||
        entry.revision !== current.revision
      )
        throw Error('STALE_VERSION')
      if (
        current.state !== 'pending' ||
        current.assigned ||
        booked.has(entry.id)
      )
        throw Error('INVALID_STATE')
      // A new assignment adds exactly one history event. Both operations check
      // current reviewer and author authority against the item's own project.
      assignReviewer(db, actor, entry)
      reserve(db, actor, {
        ...entry,
        action: 'reserve',
        revision: entry.revision + 1,
      })
    }
    db.exec('RELEASE plan_reviews')
    return entries
  } catch (error) {
    db.exec('ROLLBACK TO plan_reviews; RELEASE plan_reviews')
    throw error
  }
}
