import type { DatabaseSync } from 'node:sqlite'
import type { Actor, Item, WorkRole } from '../shared/work.js'

export type Authority = {
  uid: string
  role: WorkRole
  limit: number
  expires: number
}

export function hasControls(db: DatabaseSync) {
  return !!db
    .prepare(
      "SELECT 1 FROM pragma_table_info('projects') WHERE name='controlled'",
    )
    .get()
}

export function isControlled(db: DatabaseSync, projectId: string | undefined) {
  return (
    !!projectId &&
    hasControls(db) &&
    !!db
      .prepare('SELECT 1 FROM projects WHERE id=? AND controlled=1')
      .get(projectId)
  )
}

export function enableControls(db: DatabaseSync, id: string) {
  if (!hasControls(db))
    db.exec(
      'ALTER TABLE projects ADD COLUMN controlled INTEGER NOT NULL DEFAULT 0 CHECK(controlled IN(0,1))',
    )
  db.exec(`CREATE TABLE IF NOT EXISTS project_authorities (
    project_id TEXT NOT NULL, uid TEXT NOT NULL, role TEXT NOT NULL,
    amount_limit INTEGER NOT NULL, expires INTEGER NOT NULL,
    PRIMARY KEY(project_id,uid,role),
    FOREIGN KEY(project_id,uid) REFERENCES project_members(project_id,uid)
  ) STRICT`)
  db.prepare('UPDATE projects SET controlled=1 WHERE id=?').run(id)
}

export function authorities(db: DatabaseSync, actor: Actor) {
  const map = new Map<string, Authority[]>()
  if (!hasControls(db)) return map
  for (const row of db
    .prepare(
      `SELECT project_id,uid,role,amount_limit,expires FROM project_authorities
    WHERE ?=1 OR uid=? ORDER BY project_id,uid,role`,
    )
    .iterate(Number(actor.role === 'owner'), actor.id)) {
    const id = String(row.project_id)
    const grants = map.get(id) ?? []
    grants.push({
      uid: String(row.uid),
      role: row.role as WorkRole,
      limit: Number(row.amount_limit),
      expires: Number(row.expires),
    })
    map.set(id, grants)
  }
  return map
}

// Called after validating the owner's project revision and the target's role.
export function saveAuthority(
  db: DatabaseSync,
  projectId: string,
  uid: string,
  input: Record<string, unknown>,
) {
  const { role, limit, expires } = input
  if (!isControlled(db, projectId)) throw Error('INVALID_STATE')
  if (
    (role !== 'detect' &&
      role !== 'write' &&
      role !== 'test' &&
      role !== 'approve') ||
    typeof limit !== 'number' ||
    !Number.isSafeInteger(limit) ||
    limit < 0 ||
    typeof expires !== 'number' ||
    !Number.isSafeInteger(expires)
  )
    throw Error('INVALID_INPUT')
  const now = Date.now()
  if (
    limit === 0
      ? expires !== 0
      : expires <= now || expires > now + 365 * 86400000
  )
    throw Error('INVALID_INPUT')
  const changed =
    limit === 0
      ? db
          .prepare(
            'DELETE FROM project_authorities WHERE project_id=? AND uid=? AND role=?',
          )
          .run(projectId, uid, role)
      : db
          .prepare(
            `INSERT INTO project_authorities(project_id,uid,role,amount_limit,expires) VALUES(?,?,?,?,?)
      ON CONFLICT(project_id,uid,role) DO UPDATE SET amount_limit=excluded.amount_limit,expires=excluded.expires
      WHERE amount_limit<>excluded.amount_limit OR expires<>excluded.expires`,
          )
          .run(projectId, uid, role, limit, expires)
  return changed.changes ? role : undefined
}

export function dropAuthorities(
  db: DatabaseSync,
  projectId: string,
  uid: string,
) {
  if (hasControls(db))
    db.prepare(
      'DELETE FROM project_authorities WHERE project_id=? AND uid=?',
    ).run(projectId, uid)
}

// Role and membership checks are still required by the caller.
export function requireAuthority(
  db: DatabaseSync,
  uid: string,
  item: Pick<Item, 'projectId' | 'amount' | 'role'>,
  through = Date.now() + 1,
) {
  if (!item.projectId || !isControlled(db, item.projectId)) return
  if (
    typeof item.amount !== 'number' ||
    !Number.isSafeInteger(item.amount) ||
    item.amount <= 0 ||
    !db
      .prepare(
        'SELECT 1 FROM project_authorities WHERE project_id=? AND uid=? AND role=? AND amount_limit>=? AND expires>=?',
      )
      .get(item.projectId, uid, item.role, item.amount, through)
  )
    throw Error('FORBIDDEN')
}

// For SQL projections, w is always the item. A slot is a half-open interval,
// so an authority expiring exactly at its end covers the entire booking.
export function assignedAuthority(db: DatabaseSync, booking = false) {
  const author =
    "EXISTS(SELECT 1 FROM accounts author_account WHERE author_account.id=w.author AND author_account.enabled=1 AND author_account.role IN ('member','reviewer','owner'))"
  if (!hasControls(db)) return author
  return `${author} AND (NOT EXISTS(SELECT 1 FROM projects p WHERE p.id=json_extract(w.data,'$.projectId') AND p.controlled=1)
    OR EXISTS(SELECT 1 FROM project_authorities g
      WHERE g.project_id=json_extract(w.data,'$.projectId')
        AND g.uid=json_extract(w.data,'$.assignedReviewer')
        AND g.role=w.contribution_role
        AND json_type(w.data,'$.amount')='integer'
        AND json_extract(w.data,'$.amount') BETWEEN 1 AND g.amount_limit
        AND g.expires>${Date.now()}
        ${booking ? 'AND g.expires>=s.start+1800000' : ''}))`
}
