import type { DatabaseSync } from 'node:sqlite'
import type { Actor } from '../shared/work.js'
import { projects, projectVisible } from './projects.js'
import { initWork } from './work.js'

// Bind as a SQL parameter, including the original workspace scope.
export function scopes(db: DatabaseSync, actor: Actor) {
  return JSON.stringify(['', ...projects(db, actor).map((p) => p.id)])
}

export function projectChoice(db: DatabaseSync, actor: Actor, value: unknown) {
  if (value === undefined && !projects(db, actor).length) return ''
  if (typeof value !== 'string') throw Error('INVALID_INPUT')
  if (!projectVisible(db, actor, value)) throw Error('FORBIDDEN')
  return value
}
export function requireMember(
  db: DatabaseSync,
  id: string,
  projectId?: string,
) {
  if (!projectId) return
  const user = db
    .prepare('SELECT id,name,role FROM accounts WHERE id=? AND enabled=1')
    .get(id) as Actor | undefined
  if (!user || !projectVisible(db, user, projectId)) throw Error('FORBIDDEN')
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
