import { requireMember } from './projectPolicy.js'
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
      reviewer &&
      !db
        .prepare(
          "SELECT 1 FROM accounts WHERE id=? AND enabled=1 AND role='reviewer'",
        )
        .get(reviewer)
    ) {
      throw Error('FORBIDDEN')
    }
    if (reviewer) {
      requireMember(db, reviewer, item.projectId)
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
): void {
  asOwner(db, actor, () => {
    const rows = db
      .prepare(
        "SELECT data FROM work_items WHERE json_extract(data,'$.assignedReviewer')=?",
      )
      .all(userId)
    for (const row of rows) update(db, actor, JSON.parse(String(row.data)), '')
  })
}
