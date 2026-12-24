import { reopenPrivacy } from './reopenPrivacy.js'
import {
  authorities,
  hasControls,
  enableControls,
  saveAuthority,
  dropAuthorities,
  type Authority,
} from './authority.js'
import { assertPublicText } from '../shared/privacy.js'
import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { Actor, Item } from '../shared/work.js'
import { persistEvent } from './work.js'

type Project = {
  id: string
  name: string
  revision: number
  role: Actor['role']
  controlled?: boolean
  authorities?: Authority[]
  memberIds?: string[]
  memberRoles?: Record<string, Actor['role']>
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

function hasRoles(db: DatabaseSync) {
  return !!db
    .prepare(
      "SELECT 1 FROM pragma_table_info('project_members') WHERE name='role'",
    )
    .get()
}

function migrateRoles(db: DatabaseSync) {
  if (!hasRoles(db)) {
    db.exec(
      `ALTER TABLE project_members ADD COLUMN role TEXT CHECK(role IN ('member','reviewer','viewer'));`,
    )
  }
}

// Existing read-only snapshots may predate the role column. An account-level
// viewer is always read-only, even in a snapshot with an inconsistent override.
function effective(workspace: Actor['role'], override: unknown): Actor['role'] {
  if (workspace === 'owner' || workspace === 'viewer') return workspace
  if (override == null) return workspace
  return override === 'member' || override === 'reviewer' ? override : 'viewer'
}

export function projectRole(
  db: DatabaseSync,
  actor: Actor,
  projectId: unknown,
): Actor['role'] | undefined {
  if (projectId === undefined || projectId === null || projectId === '')
    return actor.role
  if (
    typeof projectId !== 'string' ||
    !exists(db, 'projects') ||
    !active(db, actor)
  )
    return
  if (actor.role === 'owner')
    return db.prepare('SELECT 1 FROM projects WHERE id=?').get(projectId)
      ? 'owner'
      : undefined
  const row = db
    .prepare(
      `SELECT ${hasRoles(db) ? 'm.role' : 'NULL'} AS override
    FROM project_members m JOIN projects p ON p.id=m.project_id WHERE m.project_id=? AND uid=?`,
    )
    .get(projectId, actor.id)
  if (row) return effective(actor.role, row.override)
}

export function projectVisible(
  db: DatabaseSync,
  actor: Actor,
  projectId: unknown,
): boolean {
  return projectRole(db, actor, projectId) !== undefined
}

export function projects(db: DatabaseSync, actor: Actor): Project[] {
  if (!exists(db, 'projects') || !active(db, actor)) return []
  const owner = actor.role === 'owner'
  const grants = authorities(db, actor)
  const override = hasRoles(db) ? 'm.role' : 'NULL'
  const rows = db
    .prepare(
      `SELECT p.id,p.name,p.revision,${hasControls(db) ? 'p.controlled' : '0'} AS controlled,${override} AS override
    FROM projects p LEFT JOIN project_members m ON m.project_id=p.id AND m.uid=?
    WHERE ?=1 OR m.uid IS NOT NULL ORDER BY p.name,p.id`,
    )
    .all(actor.id, Number(owner))
  const roster = new Map<string, Map<string, Actor['role']>>()
  if (owner)
    for (const row of db
      .prepare(
        `SELECT m.project_id,m.uid,a.role,${override} AS override FROM project_members m
          JOIN accounts a ON a.id=m.uid ORDER BY m.project_id,m.uid`,
      )
      .iterate()) {
      const key = String(row.project_id)
      const list = roster.get(key) ?? new Map<string, Actor['role']>()
      list.set(
        String(row.uid),
        effective(row.role as Actor['role'], row.override),
      )
      roster.set(key, list)
    }
  return rows.map((row) => {
    const project: Project = {
      id: String(row.id),
      name: String(row.name),
      revision: Number(row.revision),
      role: effective(actor.role, row.override),
    }
    if (row.controlled === 1) {
      project.controlled = true
      project.authorities = grants.get(project.id) ?? []
    }
    if (owner) {
      const members = roster.get(project.id)
      project.memberIds = [...(members?.keys() ?? [])]
      project.memberRoles = Object.fromEntries(members ?? [])
    }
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
  dropAuthorities(db, projectId, uid)
  if (
    !db
      .prepare('DELETE FROM project_members WHERE project_id=? AND uid=?')
      .run(projectId, uid).changes
  )
    return
  db.prepare('UPDATE projects SET revision=revision+1 WHERE id=?').run(
    projectId,
  )
  revokeAccess(db, owner, projectId, uid, true)
}

function revokeAccess(
  db: DatabaseSync,
  owner: Actor,
  projectId: string,
  uid: string,
  clearAuthor: boolean,
  workRole?: string,
) {
  if (clearAuthor) reopenPrivacy(db, uid, projectId)
  if (
    clearAuthor &&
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
    AND (? IS NULL OR contribution_role=?)
    AND ((?=1 AND author=?) OR json_extract(data,'$.assignedReviewer')=?)`,
    )
    .all(
      projectId,
      workRole ?? null,
      workRole ?? null,
      Number(clearAuthor),
      uid,
      uid,
    )
  const at = new Date().toISOString()
  for (const row of rows) {
    const item: Omit<Item, 'history'> = JSON.parse(String(row.data))
    if (clearAuthor && item.authorId === uid) {
      item.granted = false
      item.shared = false
      item.confirmed = false
    }
    if (exists(db, 'review_slots'))
      db.prepare('DELETE FROM review_slots WHERE item=?').run(item.id)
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
    migrateRoles(db)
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
  onAuthorityChange?: (grant: Authority) => void,
): string {
  return asOwner(db, actor, () => {
    db.exec(`CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, revision INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS project_members (
      project_id TEXT NOT NULL REFERENCES projects(id), uid TEXT NOT NULL REFERENCES accounts(id),
      PRIMARY KEY(project_id,uid)
    ) STRICT;`)
    migrateRoles(db)
    if (input.action === 'createProject') {
      if (
        input.controlled !== undefined &&
        typeof input.controlled !== 'boolean'
      )
        throw Error('INVALID_INPUT')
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
      assertPublicText(name)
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
      if (input.controlled === true) enableControls(db, id)
      return id
    }
    const { action, projectId, revision, uid, enabled, role } = input
    if (
      (action !== 'setProjectMember' &&
        action !== 'setProjectRole' &&
        action !== 'setAuthority') ||
      typeof projectId !== 'string' ||
      !projectId ||
      !Number.isSafeInteger(revision) ||
      typeof uid !== 'string' ||
      !uid ||
      (action === 'setProjectMember' && typeof enabled !== 'boolean')
    )
      throw Error('INVALID_INPUT')
    const current = db
      .prepare('SELECT revision FROM projects WHERE id=?')
      .get(projectId)
    if (!current) throw Error('NOT_FOUND')
    if (current.revision !== revision) throw Error('STALE_VERSION')

    const account = db
      .prepare(
        "SELECT role FROM accounts WHERE id=? AND enabled=1 AND role IN ('viewer','reviewer','member')",
      )
      .get(uid)
    if (!account) throw Error('FORBIDDEN')
    if (action === 'setAuthority') {
      if (
        projectRole(
          db,
          { id: uid, name: '', role: account.role as Actor['role'] },
          projectId,
        ) !== 'reviewer'
      )
        throw Error('FORBIDDEN')
      const affected = saveAuthority(db, projectId, uid, input)
      if (affected) {
        revokeAccess(db, actor, projectId, uid, false, affected.role)
        db.prepare('UPDATE projects SET revision=revision+1 WHERE id=?').run(
          projectId,
        )
        onAuthorityChange?.(affected)
      }
      return projectId
    }
    const initialRole = role === undefined ? account.role : role
    if (action === 'setProjectMember' && enabled) {
      if (!['viewer', 'reviewer', 'member'].some((r) => r === initialRole))
        throw Error('INVALID_INPUT')
      if (account.role === 'viewer' && initialRole !== 'viewer')
        throw Error('FORBIDDEN')
      const existing = db
        .prepare(
          'SELECT role FROM project_members WHERE project_id=? AND uid=?',
        )
        .get(projectId, uid)
      if (
        existing &&
        role !== undefined &&
        effective(account.role as Actor['role'], existing.role) !== role
      )
        throw Error('CONFLICT')
    }
    if (action === 'setProjectRole') {
      if (role !== 'viewer' && role !== 'reviewer' && role !== 'member')
        throw Error('INVALID_INPUT')
      if (account.role === 'viewer' && role !== 'viewer')
        throw Error('FORBIDDEN')
      const membership = db
        .prepare(
          'SELECT role FROM project_members WHERE project_id=? AND uid=?',
        )
        .get(projectId, uid)
      if (!membership) throw Error('NOT_FOUND')
      const previous = effective(account.role as Actor['role'], membership.role)
      if (previous === role) return projectId
      db.prepare(
        'UPDATE project_members SET role=? WHERE project_id=? AND uid=?',
      ).run(role, projectId, uid)
      if (role === 'viewer' || previous === 'reviewer') {
        dropAuthorities(db, projectId, uid)
        revokeAccess(db, actor, projectId, uid, role === 'viewer')
      }
    } else if (!enabled) {
      detach(db, actor, projectId, uid)
      return projectId
    } else if (
      !db
        .prepare(
          'INSERT INTO project_members(project_id,uid,role) VALUES(?,?,?) ON CONFLICT DO NOTHING',
        )
        .run(projectId, uid, initialRole as string).changes
    )
      return projectId
    db.prepare('UPDATE projects SET revision=revision+1 WHERE id=?').run(
      projectId,
    )
    return projectId
  })
}
