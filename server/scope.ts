import { isControlled, requireAuthority } from './authority.js'
import { requireMember, requireReviewer } from './projectPolicy.js'
import type { DatabaseSync } from 'node:sqlite'
import type { Actor, Item } from '../shared/work.js'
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
    if (reviewer === item.appeal?.priorReviewerId) throw Error('FORBIDDEN')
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
