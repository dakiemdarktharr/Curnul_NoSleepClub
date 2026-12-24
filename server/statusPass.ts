import { createHash, randomBytes } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { Actor, Credential } from '../shared/work.js'
import { privacyFindings } from '../shared/privacy.js'
import { sessionAllowed } from './federation.js'
import { checkPublication, pilot } from './pilot.js'
import { projectRole } from './projects.js'
import { work } from './work.js'

const lifetime = 7 * 86400000
const digest = (token: string) =>
  createHash('sha256').update(token).digest('hex')
type Status = { credential: Credential; expires: number }

function active(db: DatabaseSync, actor: Actor) {
  if (
    !db
      .prepare('SELECT 1 FROM accounts WHERE id=? AND role=? AND enabled=1')
      .get(actor.id, actor.role)
  )
    return false
  const workspace = db
    .prepare(
      "SELECT 1 FROM pragma_table_info('meta') WHERE name='workspace_code'",
    )
    .get()
    ? String(
        db.prepare('SELECT workspace_code FROM meta').get()?.workspace_code ??
          '',
      )
    : ''
  return sessionAllowed(db, actor, workspace)
}

// Ordinary private downloads do not change the standing of a shared record.
// Every other event invalidates old passes even if the fields later match again.
function anchor(db: DatabaseSync, id: string) {
  return db
    .prepare(
      `SELECT seq FROM work_history WHERE item=? AND json_extract(event,'$.action') IS NOT 'export'
    ORDER BY seq DESC LIMIT 1`,
    )
    .get(id)?.seq
}

export function issueStatus(
  db: DatabaseSync,
  actor: Actor,
  input: Record<string, unknown>,
): Status & { token: string } {
  db.exec('SAVEPOINT issue_status')
  try {
    if (actor.role === 'viewer' || !active(db, actor)) throw Error('FORBIDDEN')
    const { id, version, revision, pilotRevision } = input
    if (
      typeof id !== 'string' ||
      !id ||
      id.length > 100 ||
      id.trim() !== id ||
      typeof version !== 'number' ||
      !Number.isSafeInteger(version) ||
      version < 1 ||
      typeof revision !== 'number' ||
      !Number.isSafeInteger(revision) ||
      revision < 1 ||
      typeof pilotRevision !== 'number' ||
      !Number.isSafeInteger(pilotRevision) ||
      pilotRevision < 0
    )
      throw Error('INVALID_INPUT')
    checkPublication(db, 'export', pilotRevision)
    const row = db
      .prepare(
        `SELECT json_extract(data,'$.projectId') AS project,
        json_extract(data,'$.version') AS version,json_extract(data,'$.shared') AS shared,
        (SELECT count(*) FROM work_history WHERE item=w.id) AS revision
      FROM work_items w WHERE id=? AND author=?`,
      )
      .get(id, actor.id)
    const role = row && projectRole(db, actor, row.project)
    if (!row || !role || role === 'viewer') throw Error('NOT_FOUND')
    if (version !== row.version || revision !== row.revision)
      throw Error('STALE_VERSION')
    if (row.shared !== 1) throw Error('INVALID_STATE')
    const seq = anchor(db, id)
    if (typeof seq !== 'number') throw Error('INVALID_STATE')
    // Always run a fresh audited export. Never persist a pass in work_retries.
    const { credential } = work(db, actor, 'export', {
      id,
      version,
      pilotRevision,
    })
    if (!credential) throw Error('INVALID_STATE')
    const token = randomBytes(32).toString('hex')
    const expires = Date.now() + lifetime
    db.exec(`CREATE TABLE IF NOT EXISTS status_passes(
      item TEXT PRIMARY KEY,digest TEXT NOT NULL UNIQUE,
      anchor INTEGER NOT NULL,expires INTEGER NOT NULL) STRICT`)
    db.prepare(
      `INSERT INTO status_passes(item,digest,anchor,expires) VALUES(?,?,?,?)
      ON CONFLICT(item) DO UPDATE SET digest=excluded.digest,anchor=excluded.anchor,expires=excluded.expires`,
    ).run(id, digest(token), seq, expires)
    db.exec('RELEASE issue_status')
    return { credential, token, expires }
  } catch (error) {
    db.exec('ROLLBACK TO issue_status; RELEASE issue_status')
    throw error
  }
}

export function checkStatus(
  db: DatabaseSync,
  actor: Actor,
  token: unknown,
): Status | null {
  if (
    typeof token !== 'string' ||
    !/^[a-f0-9]{64}$/.test(token) ||
    actor.role === 'owner' ||
    !active(db, actor) ||
    pilot(db).locked ||
    !db
      .prepare(
        "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='status_passes'",
      )
      .get()
  )
    return null
  const row = db
    .prepare(
      `SELECT p.item,p.anchor,p.expires,w.author,a.role AS account_role,
      json_extract(w.data,'$.projectId') AS project,
      json_extract(w.data,'$.author') AS name,w.contribution_role AS role,
      json_extract(w.data,'$.version') AS version
    FROM status_passes p JOIN work_items w ON w.id=p.item JOIN accounts a ON a.id=w.author
    JOIN work_history h ON h.item=w.id AND h.seq=p.anchor
    WHERE p.digest=? AND p.expires>? AND w.author<>? AND a.enabled=1 AND a.role IN ('owner','reviewer','member')
      AND json_extract(w.data,'$.state')='verified'
      AND json_extract(w.data,'$.shared')=1 AND json_extract(w.data,'$.confirmed')=1 AND json_extract(w.data,'$.granted')=1
  `,
    )
    .get(digest(token), Date.now(), actor.id)
  if (
    !row ||
    projectRole(db, actor, row.project) !== 'viewer' ||
    row.anchor !== anchor(db, String(row.item))
  )
    return null
  const author: Actor = {
    id: String(row.author),
    role: row.account_role as Actor['role'],
    name: '',
  }
  const role = projectRole(db, author, row.project)
  if (
    !role ||
    role === 'viewer' ||
    !active(db, author) ||
    typeof row.name !== 'string' ||
    privacyFindings(row.name).length
  )
    return null
  return {
    credential: {
      name: row.name,
      role: row.role as Credential['role'],
      version: Number(row.version),
    },
    expires: Number(row.expires),
  }
}
