import { isControlled, requireAuthority } from './authority.js'
import { requireMember, requireReviewer } from './projectPolicy.js'
import type { DatabaseSync } from 'node:sqlite'
import type { Actor, Item } from '../shared/work.js'
import {
  carryDependencyDeclines,
  releaseDependencyHold,
  reservations,
} from './reservations.js'
import { persistEvent } from './work.js'

type RecordData = Omit<Item, 'history'>

function asOwner(db: DatabaseSync, actor: Actor, write: () => void) {
  db.exec('SAVEPOINT reviewer_scope')
  try {
    if (
      actor.role !== 'owner' ||
      !db
        .prepare(
          "SELECT 1 FROM accounts WHERE id=? AND role='owner' AND enabled=1",
        )
        .get(actor.id)
    ) {
      throw Error('FORBIDDEN')
    }
    write()
    db.exec('RELEASE reviewer_scope')
  } catch (error) {
    db.exec('ROLLBACK TO reviewer_scope; RELEASE reviewer_scope')
    throw error
  }
}

function update(
  db: DatabaseSync,
  actor: Actor,
  item: RecordData,
  reviewer: string,
) {
  if ((item.assignedReviewer ?? '') === reviewer) return
  if (reviewer) item.assignedReviewer = reviewer
  else delete item.assignedReviewer
  item.updated = new Date().toISOString()
  persistEvent(db, item, actor, 'assignReviewer', '')
}

export function setDependency(
  db: DatabaseSync,
  actor: Actor,
  input: Record<string, unknown>,
) {
  asOwner(db, actor, () => {
    const { id, version, revision, requires, enabled } = input
    const fields = [
      'action',
      'actorId',
      'sessionTag',
      'id',
      'version',
      'revision',
      'requires',
      'booking',
      'enabled',
    ]
    if (
      Object.keys(input).some((key) => !fields.includes(key)) ||
      typeof id !== 'string' ||
      !id.trim() ||
      id.length > 100 ||
      (!(requires === null && enabled === false) &&
        (typeof requires !== 'string' ||
          !requires.trim() ||
          requires.length > 100 ||
          requires === id)) ||
      typeof enabled !== 'boolean' ||
      !Number.isSafeInteger(version) ||
      !Number.isSafeInteger(revision)
    )
      throw Error('INVALID_INPUT')
    const row = db
      .prepare(
        'SELECT data,(SELECT count(*) FROM work_history WHERE item=w.id) AS revision FROM work_items w WHERE id=?',
      )
      .get(id)
    if (!row) throw Error('NOT_FOUND')
    const item: RecordData = JSON.parse(String(row.data))
    if (item.version !== version || row.revision !== revision)
      throw Error('STALE_VERSION')
    if (item.state !== 'pending') throw Error('INVALID_STATE')

    // New bookings and release/rebook do not change work_history. Only
    // invalidate a hold the owner saw and explicitly confirmed cancelling.
    const hold = reservations(db, actor).find((slot) => slot.item === id)
    if (hold?.booking !== input.booking) throw Error('STALE_VERSION')

    // Keep edges independent of work_items rebuilds during project scope migration.
    db.exec(`CREATE TABLE IF NOT EXISTS work_dependencies(
      item TEXT NOT NULL, requires TEXT NOT NULL CHECK(item<>requires),
      PRIMARY KEY(item,requires)
    ) STRICT`)
    if (requires === null) {
      // Repair only absent rows, never a valid but hidden prerequisite.
      const result = db
        .prepare(
          'DELETE FROM work_dependencies WHERE item=? AND NOT EXISTS (SELECT 1 FROM work_items WHERE id=work_dependencies.requires)',
        )
        .run(id)
      if (!result.changes) throw Error('INVALID_STATE')
    } else {
      const edges = db
        .prepare('SELECT requires FROM work_dependencies WHERE item=?')
        .all(id)
      const exists = edges.some((edge) => edge.requires === requires)
      if (!exists) {
        const target = db
          .prepare(
            "SELECT json_extract(data,'$.state') AS state FROM work_items WHERE id=?",
          )
          .get(requires)
        if (!target) throw Error('NOT_FOUND')
        if (target.state === 'expired') throw Error('INVALID_STATE')
      }
      if (enabled === exists) throw Error('INVALID_STATE')
      if (enabled && edges.length >= 12) throw Error('INVALID_INPUT')
      db.prepare(
        enabled
          ? 'INSERT INTO work_dependencies(item,requires) VALUES(?,?)'
          : 'DELETE FROM work_dependencies WHERE item=? AND requires=?',
      ).run(id, requires)
    }
    if (hold) releaseDependencyHold(db, id)
    else if (item.assignedReviewer)
      carryDependencyDeclines(
        db,
        id,
        item.assignedReviewer,
        item.version,
        Number(revision),
      )
    item.updated = new Date().toISOString()
    persistEvent(db, item, actor, 'setDependency', '')
  })
}

export function setAmount(
  db: DatabaseSync,
  actor: Actor,
  input: Record<string, unknown>,
) {
  asOwner(db, actor, () => {
    const { id, version, revision, amount } = input
    if (
      typeof id !== 'string' ||
      !id ||
      !Number.isSafeInteger(version) ||
      !Number.isSafeInteger(revision) ||
      typeof amount !== 'number' ||
      !Number.isSafeInteger(amount) ||
      amount <= 0
    )
      throw Error('INVALID_INPUT')
    const row = db
      .prepare(
        `SELECT data,(SELECT count(*) FROM work_history WHERE item=w.id) AS revision
      FROM work_items w WHERE id=?`,
      )
      .get(id)
    if (!row) throw Error('NOT_FOUND')
    const item: RecordData = JSON.parse(String(row.data))
    if (item.version !== version || row.revision !== revision)
      throw Error('STALE_VERSION')
    if (
      !isControlled(db, item.projectId) ||
      item.state !== 'pending' ||
      item.appeal ||
      item.assignedReviewer
    )
      throw Error('INVALID_STATE')
    requireMember(db, item.authorId, item.projectId)
    item.amount = amount
    item.updated = new Date().toISOString()
    persistEvent(db, item, actor, 'setAmount', String(amount))
  })
}

export function assignReviewer(
  db: DatabaseSync,
  actor: Actor,
  input: Record<string, unknown>,
): void {
  asOwner(db, actor, () => {
    const { id, version, revision, reviewer } = input
    if (
      typeof id !== 'string' ||
      !id ||
      typeof reviewer !== 'string' ||
      !Number.isSafeInteger(version) ||
      !Number.isSafeInteger(revision)
    ) {
      throw Error('INVALID_INPUT')
    }
    const row = db
      .prepare(
        `
      SELECT data,(SELECT count(*) FROM work_history WHERE item=w.id) AS revision
      FROM work_items w WHERE id=?
    `,
      )
      .get(id)
    if (!row) throw Error('NOT_FOUND')
    const item: RecordData = JSON.parse(String(row.data))
    if (item.version !== version || row.revision !== revision)
      throw Error('STALE_VERSION')
    if (item.state === 'expired') throw Error('INVALID_STATE')
    if (reviewer === item.authorId) throw Error('SELF_REVIEW')
    if (
      reviewer === item.appeal?.priorReviewerId ||
      (item.state === 'pending' && reviewer === item.appealExcluded)
    )
      throw Error('FORBIDDEN')
    if (reviewer) {
      requireReviewer(db, reviewer, item.projectId)
      requireAuthority(db, reviewer, item)
      requireMember(db, item.authorId, item.projectId)
    }
    update(db, actor, item, reviewer)
  })
}

// Called inside the same transaction as demotion or removal. Re-enabling an
// account never resurrects assignments made under its old authority.
export function clearAssignments(
  db: DatabaseSync,
  actor: Actor,
  userId: string,
  asAuthor = false,
): void {
  asOwner(db, actor, () => {
    const rows = db
      .prepare(
        asAuthor
          ? "SELECT data FROM work_items WHERE author=? AND json_extract(data,'$.assignedReviewer') IS NOT NULL"
          : "SELECT data FROM work_items WHERE json_extract(data,'$.assignedReviewer')=?",
      )
      .all(userId)
    for (const row of rows) update(db, actor, JSON.parse(String(row.data)), '')
  })
}
