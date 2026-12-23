import type { DatabaseSync } from 'node:sqlite'
import type { Actor, Item } from '../shared/work.js'
import { persistEvent } from './work.js'

export function pilot(db: DatabaseSync) {
  if (
    !db
      .prepare(
        "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='workspace_pilot'",
      )
      .get()
  )
    return { locked: false, revision: 0 }
  const row = db
    .prepare('SELECT locked,revision FROM workspace_pilot WHERE id=1')
    .get()
  if (
    !row ||
    (row.locked !== 0 && row.locked !== 1) ||
    typeof row.revision !== 'number' ||
    !Number.isSafeInteger(row.revision) ||
    row.revision < 0
  )
    throw Error('INVALID_STATE')
  return { locked: row.locked === 1, revision: row.revision }
}

// Check before stale item and retry handling. A client that predates the first
// lock remains compatible only until the workspace changes policy.
export function checkPublication(
  db: DatabaseSync,
  action: string,
  revision: unknown,
) {
  if (!['grant', 'share', 'export', 'wallet'].includes(action)) return 0
  const current = pilot(db)
  if (current.locked) throw Error('PILOT_LOCKED')
  if (
    (current.revision !== 0 || revision !== undefined) &&
    revision !== current.revision
  )
    throw Error('STALE_VERSION')
  return current.revision
}

export function setPilot(
  db: DatabaseSync,
  actor: Actor,
  input: Record<string, unknown>,
) {
  db.exec('SAVEPOINT change_pilot')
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
    const { locked, revision } = input
    if (
      typeof locked !== 'boolean' ||
      typeof revision !== 'number' ||
      !Number.isSafeInteger(revision) ||
      revision < 0
    )
      throw Error('INVALID_INPUT')
    const previous = pilot(db)
    if (previous.revision !== revision) throw Error('STALE_VERSION')
    if (previous.locked === locked) {
      db.exec('RELEASE change_pilot')
      return
    }
    if (!Number.isSafeInteger(revision + 1)) throw Error('INVALID_STATE')
    db.exec(`CREATE TABLE IF NOT EXISTS workspace_pilot(
      id INTEGER PRIMARY KEY CHECK(id=1),
      locked INTEGER NOT NULL CHECK(locked IN (0,1)),
      revision INTEGER NOT NULL
    ) STRICT`)
    db.prepare(
      `INSERT INTO workspace_pilot(id,locked,revision) VALUES(1,?,?)
      ON CONFLICT(id) DO UPDATE SET locked=excluded.locked,revision=excluded.revision`,
    ).run(Number(locked), revision + 1)
    let cleared = 0
    if (locked) {
      const at = new Date().toISOString()
      // Include every project and retired author. The owner-visible projection
      // is not the source of truth for revocation.
      const rows = db
        .prepare(
          `SELECT data FROM work_items WHERE json_extract(data,'$.granted')=1 OR json_extract(data,'$.shared')=1`,
        )
        .all()
      for (const row of rows) {
        const item: Omit<Item, 'history'> = JSON.parse(String(row.data))
        item.granted = false
        item.shared = false
        item.updated = at
        persistEvent(db, item, actor, 'pilotLock', '')
        cleared++
      }
    }
    db.exec('RELEASE change_pilot')
    return { locked, revision: revision + 1, cleared }
  } catch (error) {
    db.exec('ROLLBACK TO change_pilot; RELEASE change_pilot')
    throw error
  }
}
