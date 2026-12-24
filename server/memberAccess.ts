import { createHash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { WorkspaceData } from '../shared/session.js'

// The role alone cannot distinguish a round trip back to the same role.
// Increment in the membership transaction, including for legacy callers.
export function advanceAccess(db: DatabaseSync, uid: string) {
  db.exec(`CREATE TABLE IF NOT EXISTS workspace_access (
    uid TEXT PRIMARY KEY, revision INTEGER NOT NULL CHECK(revision BETWEEN 1 AND 9007199254740991)
  ) STRICT`)
  db.prepare(
    `INSERT INTO workspace_access(uid,revision) VALUES(?,1)
    ON CONFLICT(uid) DO UPDATE SET revision=revision+1`,
  ).run(uid)
}

// Use the same ordered, server-built snapshot for the owner confirmation and
// its precondition check. Exclude evidence, sessions and audit history.
export function memberAccess(db: DatabaseSync, data: WorkspaceData) {
  if (data.actor.role !== 'owner') throw Error('FORBIDDEN')
  const revisions = new Map<string, number>()
  if (
    db
      .prepare(
        "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='workspace_access'",
      )
      .get()
  )
    for (const row of db
      .prepare('SELECT uid,revision FROM workspace_access')
      .iterate())
      revisions.set(String(row.uid), Number(row.revision))
  const fingerprints: Record<string, string> = {}
  for (const { id, name, role } of data.members) {
    if (role === 'owner') continue
    const items = data.items.filter(
      (item) => item.authorId === id || item.assignedReviewer === id,
    )
    const affected = new Set(items.map((item) => item.id))
    const snapshot = [
      data.code,
      id,
      name,
      role,
      revisions.get(id) ?? 0,
      data.federatedIds?.includes(id),
      data.suspendedReviewerIds?.includes(id),
      data.projects
        .filter((project) => project.memberIds?.includes(id))
        .map((project) => [
          project.id,
          project.revision,
          project.memberRoles?.[id],
          project.authorities?.filter((grant) => grant.uid === id),
        ]),
      items.map((item) => [
        item.id,
        item.authorId,
        item.assignedReviewer,
        item.projectId,
        item.version,
        item.history.length,
        item.state,
        item.confirmed,
        item.granted,
        item.shared,
      ]),
      data.slots.filter(
        (slot) => slot.reviewer === id || affected.has(slot.item),
      ),
      data.slotReplies?.filter((reply) => affected.has(reply.item)),
      data.availability?.find((row) => row.uid === id),
      data.nominations
        .filter((row) => row.uid === id)
        .map((row) => [row.id, row.state]),
    ]
    fingerprints[id] = createHash('sha256')
      .update(JSON.stringify(snapshot))
      .digest('hex')
  }
  return fingerprints
}
