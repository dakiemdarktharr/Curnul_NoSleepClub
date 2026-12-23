import { scopes, projectChoice, requireMember } from './projectPolicy.js'
import { assertPublicText } from '../shared/privacy.js'
import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { Actor, WorkRole } from '../shared/work.js'
import { createFromEvidence, invalidateEvidence } from './work.js'

export type Nomination = {
  id: string
  uid: string
  role: WorkRole
  title: string
  state:
    'offered' | 'accepted' | 'declined' | 'inquiry' | 'cancelled' | 'expired'
  reason: string
  itemId: string
  projectId?: string
  linkId?: string
}

function initialized(db: DatabaseSync) {
  return !!db
    .prepare(
      "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='nominations'",
    )
    .get()
}

function init(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS nominations (
      id TEXT PRIMARY KEY, uid TEXT NOT NULL REFERENCES accounts(id),
      link_id TEXT NOT NULL, ticket TEXT NOT NULL, sop TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('detect','write','test','approve')),
      title TEXT NOT NULL, owner_id TEXT NOT NULL, created TEXT NOT NULL,
      state TEXT NOT NULL DEFAULT 'offered' CHECK(state IN ('offered','accepted','declined','inquiry','cancelled','expired')),
      reason TEXT NOT NULL DEFAULT '', item_id TEXT NOT NULL DEFAULT ''
    ) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS nomination_active
    ON nominations(link_id,uid,role) WHERE state IN ('offered','inquiry','accepted');
  `)
  if (!hasScope(db))
    db.exec(
      "ALTER TABLE nominations ADD COLUMN project_id TEXT NOT NULL DEFAULT ''",
    )
}

function hasScope(db: DatabaseSync) {
  return !!db
    .prepare(
      "SELECT 1 FROM pragma_table_info('nominations') WHERE name='project_id'",
    )
    .get()
}

function active(db: DatabaseSync, actor: Actor) {
  return (
    ['owner', 'reviewer', 'member'].includes(actor.role) &&
    !!db
      .prepare('SELECT 1 FROM accounts WHERE id=? AND role=? AND enabled=1')
      .get(actor.id, actor.role)
  )
}

// Select only the recipient's own fields, without joining or serializing source IDs.
export function nominations(db: DatabaseSync, actor: Actor): Nomination[] {
  if (!initialized(db) || !active(db, actor)) return []
  const scoped = hasScope(db)
  const columns =
    'id,uid,role,title,state,reason,item_id AS itemId' +
    (scoped ? ',project_id AS projectId' : '')
  const clean = (rows: unknown[]) =>
    (rows as Nomination[]).map((n) => {
      if (!n.projectId) delete n.projectId
      return n
    })
  if (actor.role === 'owner') {
    return clean(
      db
        .prepare(
          `SELECT ${columns},link_id AS linkId FROM nominations ORDER BY rowid DESC`,
        )
        .all(),
    )
  }
  return clean(
    db
      .prepare(
        `SELECT ${columns} FROM nominations WHERE uid=? ${scoped ? 'AND project_id IN (SELECT value FROM json_each(?))' : ''} ORDER BY rowid DESC`,
      )
      .all(actor.id, ...(scoped ? [scopes(db, actor)] : [])),
  )
}

const normalize = (s: string) =>
  s.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim()
function summary(input: unknown, privateFields: string[]) {
  if (
    typeof input !== 'string' ||
    !input.trim() ||
    input.length > 100 ||
    /[\p{Cc}\p{Cf}]/u.test(input)
  )
    throw Error('INVALID_INPUT')
  const title = normalize(input)
  if (
    /@|:\/\/|\b(?:www\.|https?:)|[\p{L}\p{N}-]+\.\p{L}{2,}|\p{Nd}{7}/u.test(
      title,
    )
  )
    throw Error('INVALID_INPUT')
  const tokens = new Set(title.split(/[^\p{L}\p{N}]+/u))
  for (const raw of privateFields) {
    const field = normalize(raw)
    const shortCode = /^[\p{L}\p{N}]{1,2}$/u.test(field)
    if (field && (shortCode ? tokens.has(field) : title.includes(field)))
      throw Error('INVALID_INPUT')
  }
  assertPublicText(input.trim())
  return input.trim()
}

function offer(db: DatabaseSync, actor: Actor, input: Record<string, unknown>) {
  const { uid, role, linkId } = input
  if (actor.role !== 'owner') throw Error('FORBIDDEN')
  if (
    typeof uid !== 'string' ||
    typeof linkId !== 'string' ||
    typeof role !== 'string' ||
    !['detect', 'write', 'test', 'approve'].includes(role)
  )
    throw Error('INVALID_INPUT')
  if (
    !db
      .prepare(
        "SELECT 1 FROM accounts WHERE id=? AND enabled=1 AND role IN ('reviewer','member')",
      )
      .get(uid)
  )
    throw Error('FORBIDDEN')
  if (
    !db
      .prepare(
        "SELECT 1 FROM pragma_table_info('intake_links') WHERE name='link_id'",
      )
      .get()
  )
    throw Error('STALE_VERSION')
  const projectId = projectChoice(db, actor, input.projectId)
  requireMember(db, uid, projectId)
  const pair = db
    .prepare(
      `
    SELECT l.ticket,l.sop,t.title AS ticketTitle,s.title AS sopTitle
    FROM intake_links l JOIN intake_events t ON t.id=l.ticket AND t.source='ticket'
    JOIN intake_events s ON s.id=l.sop AND s.source='sop'
    WHERE l.link_id=?
  `,
    )
    .get(linkId)
  if (!pair) throw Error('STALE_VERSION')
  const title = summary(input.title, [
    linkId,
    ...Object.values(pair).map(String),
  ])
  init(db)
  // A new link UUID cannot erase a decline for this role on the same source pair.
  const prior = db
    .prepare(
      `
    SELECT 1 FROM nominations WHERE uid=? AND role=? AND (
      (link_id=? AND state IN ('offered','inquiry','accepted')) OR
      (ticket=? AND sop=? AND state='declined'))
  `,
    )
    .get(uid, role, linkId, pair.ticket, pair.sop)
  if (prior) throw Error('CONFLICT')
  db.prepare(
    `
    INSERT INTO nominations(id,uid,link_id,ticket,sop,role,title,owner_id,created,project_id)
    VALUES(?,?,?,?,?,?,?,?,?,?)
  `,
  ).run(
    randomUUID(),
    uid,
    linkId,
    pair.ticket,
    pair.sop,
    role,
    title,
    actor.id,
    new Date().toISOString(),
    projectId,
  )
}

function change(
  db: DatabaseSync,
  actor: Actor,
  input: Record<string, unknown>,
) {
  if (!active(db, actor)) throw Error('FORBIDDEN')
  const { action, id, reason } = input
  if (action === 'nominate') return offer(db, actor, input)
  if (
    typeof id !== 'string' ||
    !id ||
    typeof action !== 'string' ||
    ![
      'acceptNomination',
      'declineNomination',
      'inquireNomination',
      'cancelNomination',
    ].includes(action)
  )
    throw Error('INVALID_INPUT')
  const cancelling = action === 'cancelNomination'
  if (cancelling !== (actor.role === 'owner')) throw Error('FORBIDDEN')
  if (!initialized(db)) throw Error('FORBIDDEN')
  const row = db
    .prepare(
      `SELECT uid,state,title,role,link_id${hasScope(db) ? ',project_id' : ''} FROM nominations WHERE id=?`,
    )
    .get(id)
  if (!row || (!cancelling && row.uid !== actor.id)) throw Error('FORBIDDEN')
  const projectId = String(row.project_id ?? '')
  if (!cancelling) requireMember(db, actor.id, projectId)
  if (input.projectId !== undefined && input.projectId !== projectId)
    throw Error('INVALID_INPUT')
  if (
    row.state !== 'offered' &&
    !(row.state === 'inquiry' && (cancelling || action === 'declineNomination'))
  )
    throw Error('INVALID_STATE')
  if (
    !db.prepare('SELECT 1 FROM intake_links WHERE link_id=?').get(row.link_id)
  )
    throw Error('STALE_VERSION')
  if (cancelling || action === 'declineNomination') {
    db.prepare('UPDATE nominations SET state=? WHERE id=?').run(
      cancelling ? 'cancelled' : 'declined',
      id,
    )
  } else if (action === 'inquireNomination') {
    if (
      typeof reason !== 'string' ||
      !['role', 'scope', 'other'].includes(reason)
    )
      throw Error('INVALID_INPUT')
    db.prepare(
      "UPDATE nominations SET state='inquiry', reason=? WHERE id=?",
    ).run(reason, id)
  } else {
    const itemId = createFromEvidence(db, actor, {
      title: String(row.title),
      role: row.role as WorkRole,
      nominationId: id,
      projectId,
    })
    db.prepare(
      "UPDATE nominations SET state='accepted',item_id=? WHERE id=?",
    ).run(itemId, id)
  }
}

function atomic(db: DatabaseSync, fn: () => void) {
  db.exec('SAVEPOINT nomination_update')
  try {
    fn()
    db.exec('RELEASE nomination_update')
  } catch (error) {
    db.exec('ROLLBACK TO nomination_update; RELEASE nomination_update')
    throw error
  }
}

export function nominate(
  db: DatabaseSync,
  actor: Actor,
  input: Record<string, unknown>,
): void {
  atomic(db, () => change(db, actor, input))
}

// Called inside the same transaction that updates the source or removes the link.
export function reconcile(db: DatabaseSync, actor: Actor): void {
  if (actor.role !== 'owner' || !active(db, actor)) throw Error('FORBIDDEN')
  if (!initialized(db)) return
  atomic(db, () => {
    const stale = db
      .prepare(
        `
      SELECT id,item_id,state FROM nominations n
      WHERE n.state IN ('offered','accepted','inquiry')
        AND NOT EXISTS(SELECT 1 FROM intake_links l WHERE l.link_id=n.link_id)
    `,
      )
      .all()
    const expire = db.prepare(
      "UPDATE nominations SET state='expired' WHERE id=?",
    )
    for (const row of stale) {
      if (row.state === 'accepted')
        invalidateEvidence(db, actor, String(row.item_id))
      expire.run(row.id)
    }
  })
}

export function cancelPending(db: DatabaseSync, uid: string): void {
  if (initialized(db))
    db.prepare(
      "UPDATE nominations SET state='cancelled' WHERE uid=? AND state IN ('offered','inquiry')",
    ).run(uid)
}

// A linked revision is immutable. Only a fresh offer may replace a closed item.
// Keep the old nomination and work history; never reuse the employee's consent.
export function closeForCorrection(db: DatabaseSync, itemId: string) {
  if (initialized(db))
    db.prepare(
      "UPDATE nominations SET state='cancelled' WHERE item_id=? AND state='accepted'",
    ).run(itemId)
}
