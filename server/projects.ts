import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { Actor, Item } from '../shared/work.js'
import { persistEvent } from './work.js'

type Project = {
  id: string
  name: string
  revision: number
  memberIds?: string[]
}

function exists(db: DatabaseSync, table: string) {
  return !!db
    .prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?")
    .get(table)
}

function active(db: DatabaseSync, actor: Actor) {
  return !!db
    .prepare('SELECT 1 FROM accounts WHERE id=? AND role=? AND enabled=1')
    .get(actor.id, actor.role)
}

export function projectVisible(
  db: DatabaseSync,
  actor: Actor,
  projectId: unknown,
): boolean {
  // The caller still enforces the item's own access rules, including for legacy rows.
  if (projectId === undefined || projectId === null || projectId === '')
    return true
  if (
    typeof projectId !== 'string' ||
    !exists(db, 'projects') ||
    !active(db, actor)
  )
    return false
  return !!db
    .prepare(
      `SELECT 1 FROM projects p WHERE id=? AND
    (?=1 OR EXISTS (SELECT 1 FROM project_members WHERE project_id=p.id AND uid=?))`,
    )
    .get(projectId, Number(actor.role === 'owner'), actor.id)
}

export function projects(db: DatabaseSync, actor: Actor): Project[] {
  if (!exists(db, 'projects') || !active(db, actor)) return []
  const owner = actor.role === 'owner'
  const rows = db
    .prepare(
      `SELECT id,name,revision FROM projects p WHERE
    ?=1 OR EXISTS (SELECT 1 FROM project_members WHERE project_id=p.id AND uid=?)
    ORDER BY name,id`,
    )
    .all(Number(owner), actor.id)
  const roster = new Map<string, string[]>()
  if (owner)
    for (const row of db
      .prepare(
        'SELECT project_id,uid FROM project_members ORDER BY project_id,uid',
      )
      .iterate()) {
      const key = String(row.project_id)
      const list = roster.get(key) ?? []
      list.push(String(row.uid))
      roster.set(key, list)
    }
  return rows.map((row) => {
    const project: Project = {
      id: String(row.id),
      name: String(row.name),
      revision: Number(row.revision),
    }
    if (owner) project.memberIds = roster.get(project.id) ?? []
    return project
  })
}

function asOwner<T>(db: DatabaseSync, actor: Actor, write: () => T): T {
  db.exec('SAVEPOINT project_change')
  try {
    if (actor.role !== 'owner' || !active(db, actor)) throw Error('FORBIDDEN')
    const result = write()
    db.exec('RELEASE project_change')
    return result
  } catch (error) {
    db.exec('ROLLBACK TO project_change; RELEASE project_change')
    throw error
  }
}

function detach(
  db: DatabaseSync,
  owner: Actor,
  projectId: string,
  uid: string,
) {
  if (
    !db
      .prepare('DELETE FROM project_members WHERE project_id=? AND uid=?')
      .run(projectId, uid).changes
  )
    return
  db.prepare('UPDATE projects SET revision=revision+1 WHERE id=?').run(
    projectId,
  )
  if (
    db
      .prepare(
        "SELECT 1 FROM pragma_table_info('nominations') WHERE name='project_id'",
      )
      .get()
  ) {
    db.prepare(
      `UPDATE nominations SET state='cancelled' WHERE uid=? AND project_id=? AND state IN ('offered','inquiry')`,
    ).run(uid, projectId)
  }
  if (!exists(db, 'work_items')) return
  const rows = db
    .prepare(
      `SELECT data FROM work_items WHERE json_extract(data,'$.projectId')=?
    AND (author=? OR json_extract(data,'$.assignedReviewer')=?)`,
    )
    .all(projectId, uid, uid)
  const at = new Date().toISOString()
  for (const row of rows) {
    const item: Omit<Item, 'history'> = JSON.parse(String(row.data))
    if (item.authorId === uid) {
      item.granted = false
      item.shared = false
      item.confirmed = false
    }
    delete item.assignedReviewer
    item.updated = at
    persistEvent(db, item, owner, 'projectAccess', '')
  }
}

export function removeFromProjects(
  db: DatabaseSync,
  owner: Actor,
  uid: string,
): void {
  asOwner(db, owner, () => {
    if (!exists(db, 'project_members')) return
    for (const row of db
      .prepare('SELECT project_id FROM project_members WHERE uid=?')
      .all(uid)) {
      detach(db, owner, String(row.project_id), uid)
    }
  })
}

export function mutateProject(
  db: DatabaseSync,
  actor: Actor,
  input: Record<string, unknown>,
): string {
  return asOwner(db, actor, () => {
    db.exec(`CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, revision INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS project_members (
      project_id TEXT NOT NULL REFERENCES projects(id), uid TEXT NOT NULL REFERENCES accounts(id),
      PRIMARY KEY(project_id,uid)
    ) STRICT;`)
    if (input.action === 'createProject') {
      if (typeof input.name !== 'string') throw Error('INVALID_INPUT')
      const name = input.name.trim().normalize('NFC')
      if (
        /[\p{Cc}\p{Cf}\p{Cs}]/u.test(name) ||
        [
          'workspace',
          'toàn không gian',
          'choose scope',
          'chọn phạm vi',
        ].includes(name.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' '))
      )
        throw Error('INVALID_INPUT')
      if (!name || name.length > 80 || /[\u0000-\u001f\u007f]/.test(name))
        throw Error('INVALID_INPUT')
      if (
        db
          .prepare('SELECT name FROM projects')
          .all()
          .some((row) => String(row.name).toLowerCase() === name.toLowerCase())
      )
        throw Error('CONFLICT')
      const id = randomUUID()
      db.prepare('INSERT INTO projects(id,name,revision) VALUES(?,?,1)').run(
        id,
        name,
      )
      return id
    }
    const { projectId, revision, uid, enabled } = input
    if (
      input.action !== 'setProjectMember' ||
      typeof projectId !== 'string' ||
      !projectId ||
      !Number.isSafeInteger(revision) ||
      typeof uid !== 'string' ||
      !uid ||
      typeof enabled !== 'boolean'
    )
      throw Error('INVALID_INPUT')
    const current = db
      .prepare('SELECT revision FROM projects WHERE id=?')
      .get(projectId)
    if (!current) throw Error('NOT_FOUND')
    if (current.revision !== revision) throw Error('STALE_VERSION')
    if (
      !db
        .prepare(
          "SELECT 1 FROM accounts WHERE id=? AND enabled=1 AND role IN ('viewer','reviewer','member')",
        )
        .get(uid)
    )
      throw Error('FORBIDDEN')
    if (!enabled) detach(db, actor, projectId, uid)
    else if (
      db
        .prepare(
          'INSERT INTO project_members(project_id,uid) VALUES(?,?) ON CONFLICT DO NOTHING',
        )
        .run(projectId, uid).changes
    ) {
      db.prepare('UPDATE projects SET revision=revision+1 WHERE id=?').run(
        projectId,
      )
    }
    return projectId
  })
}
