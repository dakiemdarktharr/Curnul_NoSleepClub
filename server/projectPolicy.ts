import type { DatabaseSync } from 'node:sqlite'
import type { Actor } from '../shared/work.js'
import { projects, projectRole } from './projects.js'
import { initWork } from './work.js'
import { sessionAllowed } from './federation.js'

// Bind as a SQL parameter, including the original workspace scope.
export function effectiveScopes(db: DatabaseSync, actor: Actor) {
  const all = [{ id: '', role: actor.role }, ...projects(db, actor)]
  const ids = (when: (role: Actor['role']) => boolean) =>
    JSON.stringify(all.filter((p) => when(p.role)).map((p) => p.id))
  return {
    contribute: ids((r) => r === 'member' || r === 'reviewer' || r === 'owner'),
    review: ids((r) => r === 'reviewer'),
    view: ids((r) => r === 'viewer'),
  }
}
export function scopes(db: DatabaseSync, actor: Actor) {
  return effectiveScopes(db, actor).contribute
}
function contributor(role: Actor['role'] | undefined) {
  return role === 'owner' || role === 'member' || role === 'reviewer'
}
export function requireReviewer(
  db: DatabaseSync,
  id: string,
  projectId?: string,
  operation: 'reserve' | 'release' | 'assign' = 'assign',
) {
  const user = db
    .prepare('SELECT id,role FROM accounts WHERE id=? AND enabled=1')
    .get(id) as Actor | undefined
  if (
    !user ||
    projectRole(db, user, projectId) !== 'reviewer' ||
    (operation !== 'release' && !sessionAllowed(db, user))
  )
    throw Error('FORBIDDEN')
}
export function projectChoice(db: DatabaseSync, actor: Actor, value: unknown) {
  if (value === undefined && !projects(db, actor).length) return ''
  if (typeof value !== 'string') throw Error('INVALID_INPUT')
  if (!contributor(projectRole(db, actor, value))) throw Error('FORBIDDEN')
  return value
}
export function requireMember(
  db: DatabaseSync,
  id: string,
  projectId?: string,
) {
  const user = db
    .prepare('SELECT id,role FROM accounts WHERE id=? AND enabled=1')
    .get(id) as Actor | undefined
  if (!user || !contributor(projectRole(db, user, projectId)))
    throw Error('FORBIDDEN')
}

// Called once when a legacy workspace creates its first project. The outer
// transaction protects readers. Empty child tables before replacing the parent
// so SQLite enforces foreign keys throughout, including on restored rows.
export function upgradeProjectScope(db: DatabaseSync) {
  if (
    db
      .prepare(
        "SELECT 1 FROM pragma_table_xinfo('work_items') WHERE name='project_scope'",
      )
      .get()
  )
    return
  if (!db.isTransaction) throw Error('INVALID_STATE')
  const children = ['work_history', 'work_retries']
  if (
    db
      .prepare(
        "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='review_slots'",
      )
      .get()
  )
    children.push('review_slots')
  for (const table of children)
    db.exec(
      'CREATE TEMP TABLE old_' +
        table +
        ' AS SELECT * FROM ' +
        table +
        '; DELETE FROM ' +
        table,
    )
  db.exec(
    'CREATE TEMP TABLE old_work AS SELECT id,data FROM work_items; DROP TABLE work_items',
  )
  initWork(db)
  db.exec(
    'INSERT INTO work_items(id,data) SELECT id,data FROM old_work; DROP TABLE temp.old_work',
  )
  for (const table of children)
    db.exec(
      'INSERT INTO ' +
        table +
        ' SELECT * FROM old_' +
        table +
        '; DROP TABLE temp.old_' +
        table,
    )
  if (db.prepare('PRAGMA foreign_key_check').get()) throw Error('INVALID_STATE')
}
