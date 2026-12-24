import { checkPublication, pilot } from './pilot.js'
import { checkDependencies, staleApprovals } from './dependencies.js'
import { blockedHolds, releaseDependencyHold } from './reservations.js'
import { requireCosign } from './pairedReview.js'
import { assertPublicText, privacyFindings } from '../shared/privacy.js'
import { assignedAuthority, requireAuthority } from './authority.js'
import { reopenNomination } from './appealSource.js'
import {
  effectiveScopes,
  projectChoice,
  requireMember,
} from './projectPolicy.js'
import { projectRole } from './projects.js'
import { sessionAllowed } from './federation.js'
import { createHash, randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type {
  Actor,
  Credential,
  Item,
  WorkAction,
  WorkEvent,
  WorkResult,
  WorkRole,
  WorkSnapshot,
} from '../shared/work'

type Input = Record<string, unknown>
type RecordData = Omit<Item, 'history'>

export function initWork(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS work_items (
      id TEXT PRIMARY KEY,
      data TEXT NOT NULL CHECK(json_valid(data)),
      author TEXT GENERATED ALWAYS AS (json_extract(data,'$.authorId')) STORED,
      source TEXT GENERATED ALWAYS AS (json_extract(data,'$.source')) STORED,
      contribution_role TEXT GENERATED ALWAYS AS (json_extract(data,'$.role')) STORED,
      project_scope TEXT GENERATED ALWAYS AS (coalesce(json_extract(data,'$.projectId'),'')) STORED,
      UNIQUE(author,source,contribution_role,project_scope)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS work_history (
      seq INTEGER PRIMARY KEY,
      item TEXT NOT NULL REFERENCES work_items(id),
      actor TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      event TEXT NOT NULL CHECK(json_valid(event)),
      revision TEXT
    ) STRICT;
    CREATE TABLE IF NOT EXISTS work_retries (
      actor TEXT NOT NULL,
      request_id TEXT NOT NULL,
      fingerprint TEXT NOT NULL,
      item TEXT NOT NULL REFERENCES work_items(id),
      version INTEGER NOT NULL,
      PRIMARY KEY(actor,request_id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS work_item_history ON work_history(item,seq);
  `)
}

function fail(code: string): never {
  throw new Error(code)
}
function text(value: unknown, max: number) {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.length > max ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)
  )
    fail('INVALID_INPUT')
  return value.trim()
}
function fields(input: Input) {
  const role = text(input.role, 12)
  if (!['detect', 'write', 'test', 'approve'].includes(role))
    fail('INVALID_INPUT')
  return {
    title: text(input.title, 140),
    role: role as WorkRole,
    source: text(input.source, 240),
    evidence: text(input.evidence, 1500),
  }
}
// Generated evidence sources are opaque IDs; only manual sources carry user text.
function manualFields(input: Input) {
  const values = fields(input)
  assertPublicText(values.title)
  assertPublicText(values.source)
  assertPublicText(values.evidence)
  return values
}
function canReview(actor: Actor) {
  return actor.role === 'reviewer' || actor.role === 'owner'
}
function active(db: DatabaseSync, actor: Actor) {
  return (
    !!db
      .prepare(
        "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='accounts'",
      )
      .get() &&
    !!db
      .prepare('SELECT 1 FROM accounts WHERE id=? AND role=? AND enabled=1')
      .get(actor.id, actor.role)
  )
}
// Legacy rows have no assignedReviewer. NULL never grants access.
const scopeField = "coalesce(json_extract(w.data,'$.projectId'),'')"
function visible(db: DatabaseSync) {
  return `(?=1 OR w.author=? OR
  (json_extract(w.data,'$.assignedReviewer')=? AND ${assignedAuthority(db)} AND ${scopeField} IN (SELECT value FROM json_each(?))))
  AND ${scopeField} IN (SELECT value FROM json_each(?))`
}
function visibility(actor: Actor, allowed: ReturnType<typeof effectiveScopes>) {
  return [
    Number(actor.role === 'owner'),
    actor.id,
    actor.id,
    allowed.review,
    allowed.contribute,
  ]
}
// G07: the author's private copy does not grant workspace viewers access.
function privateCredential(item: RecordData): Credential | undefined {
  if (item.state === 'verified' && item.confirmed && item.granted) {
    return { name: item.author, role: item.role, version: item.version }
  }
}

export function snapshot(db: DatabaseSync, actor: Actor): WorkSnapshot {
  const result: WorkSnapshot = { items: [], credentials: [] }
  if (!active(db, actor)) return result
  const allowed = effectiveScopes(db, actor)
  if (allowed.view !== '[]' && !pilot(db).locked) {
    // Project only the approved credential fields. Never return source IDs or audit counts.
    const rows = db
      .prepare(
        `
      SELECT w.author AS uid, a.role AS account_role, json_extract(data,'$.projectId') AS project,
             json_extract(data,'$.author') AS name, contribution_role AS role,
             json_extract(data,'$.version') AS version
      FROM work_items w JOIN accounts a ON a.id=w.author
      WHERE coalesce(json_extract(data,'$.projectId'),'') IN (SELECT value FROM json_each(?))
        AND a.enabled=1 AND a.role IN ('member','reviewer','owner')
        AND json_extract(data,'$.state')='verified'
        AND json_extract(data,'$.confirmed')=1 AND json_extract(data,'$.granted')=1
        AND json_extract(data,'$.shared')=1 ORDER BY name, role, version
    `,
      )
      .all(allowed.view)
    // A stale shared flag must not outlive author access. Cache within this
    // projection only so a later membership or organization change takes effect.
    const enabled = new Map<string, boolean>()
    const rights = new Map<string, boolean>()
    result.credentials = rows
      .filter((row) => {
        if (typeof row.name !== 'string' || privacyFindings(row.name).length)
          return false
        const author: Actor = {
          id: String(row.uid),
          role: row.account_role as Actor['role'],
          name: row.name,
        }
        if (!enabled.has(author.id))
          enabled.set(author.id, sessionAllowed(db, author))
        if (!enabled.get(author.id)) return false
        const key = JSON.stringify([author.id, row.project])
        if (!rights.has(key)) {
          const role = projectRole(db, author, row.project)
          rights.set(key, !!role && role !== 'viewer')
        }
        return rights.get(key)
      })
      .map((row) => ({
        name: String(row.name),
        role: row.role as WorkRole,
        version: Number(row.version),
      }))
  }
  if (actor.role === 'viewer') return result
  if (!canReview(actor) && actor.role !== 'member') fail('FORBIDDEN')
  const items = new Map<string, Item>()
  const scope = visibility(actor, allowed)
  const rows = db
    .prepare(
      `
    SELECT w.id,w.data FROM work_items w WHERE ${visible(db)}
    ORDER BY json_extract(data,'$.updated') DESC,id
  `,
    )
    .all(...scope)
  for (const row of rows) {
    items.set(String(row.id), { ...JSON.parse(String(row.data)), history: [] })
  }
  const events = db
    .prepare(
      `
    SELECT h.item,h.event FROM work_history h JOIN work_items w ON h.item=w.id
    WHERE ${visible(db)} ORDER BY h.seq
  `,
    )
    .iterate(...scope)
  for (const row of events) {
    const event: WorkEvent = JSON.parse(String(row.event))
    // Preserve the revision count without exposing another person's booking.
    if (actor.role !== 'owner' && event.action === 'dependencyRelease') {
      event.action = 'setDependency'
      event.actor = 'System'
      event.note = ''
    }
    items.get(String(row.item))?.history.push(event)
  }
  result.items = [...items.values()]
  return result
}

function load(db: DatabaseSync, id: string): RecordData {
  const row = db.prepare('SELECT data FROM work_items WHERE id=?').get(id)
  if (!row) fail('NOT_FOUND')
  return JSON.parse(String(row.data))
}
function accessible(db: DatabaseSync, actor: Actor, id: string): RecordData {
  const row = db
    .prepare(`SELECT w.data FROM work_items w WHERE w.id=? AND ${visible(db)}`)
    .get(id, ...visibility(actor, effectiveScopes(db, actor)))
  if (!row) fail('NOT_FOUND')
  const item = JSON.parse(String(row.data))
  return item
}
const independent = ['verify', 'changes', 'decline', 'grant', 'revoke']
const own = [
  'revise',
  'appeal',
  'confirm',
  'withdraw',
  'share',
  'unshare',
  'export',
]
function resetPermissions(item: RecordData) {
  item.granted = false
  item.shared = false
  item.confirmed = false
}

function appeal(db: DatabaseSync, item: RecordData, input: Input) {
  const { reason, revision } = input
  if (reason !== 'role' && reason !== 'evidence' && reason !== 'procedure')
    fail('INVALID_INPUT')
  // Revision counts the entire history. Eligibility and the decision maker
  // belong only to this version, even if the same display name is reused.
  const history = db
    .prepare(
      `SELECT count(*) AS revision,
    count(*) FILTER (WHERE json_extract(event,'$.version')=? AND json_extract(event,'$.action')='appeal') AS appeals
    FROM work_history WHERE item=?`,
    )
    .get(item.version, item.id)!
  if (history.revision !== revision) fail('STALE_VERSION')
  if (
    history.appeals !== 0 ||
    (item.state !== 'declined' && item.state !== 'changes')
  )
    fail('INVALID_STATE')
  const prior = db
    .prepare(
      `SELECT actor FROM work_history
    WHERE item=? AND json_extract(event,'$.version')=?
      AND json_extract(event,'$.action') IN ('decline','changes')
    ORDER BY seq DESC LIMIT 1`,
    )
    .get(item.id, item.version)
  if (typeof prior?.actor !== 'string' || !prior.actor) fail('INVALID_STATE')
  item.appeal = { priorReviewerId: prior.actor, reason }
  item.state = 'pending'
  item.reviewer = ''
  item.note = ''
  delete item.assignedReviewer
  resetPermissions(item)
  return reason
}

function checkAppealReviewer(item: RecordData, actor: Actor, action: string) {
  if (
    item.appeal?.priorReviewerId === actor.id ||
    (item.appealExcluded === actor.id &&
      (action === 'changes' ||
        (item.state === 'pending' &&
          (action === 'verify' || action === 'decline'))))
  )
    fail('FORBIDDEN')
}

function apply(
  db: DatabaseSync,
  item: RecordData,
  actor: Actor,
  action: WorkAction,
  input: Input,
): string {
  if (independent.includes(action)) {
    if (!canReview(actor)) fail('FORBIDDEN')
    if (item.authorId === actor.id) fail('SELF_REVIEW')
    checkAppealReviewer(item, actor, action)
  } else if (item.authorId !== actor.id) fail('FORBIDDEN')
  if (input.version !== item.version) fail('STALE_VERSION')
  if (item.state === 'expired') fail('INVALID_STATE')
  if (action === 'appeal') return appeal(db, item, input)
  if (action === 'revise') {
    if (item.linked) fail('INVALID_STATE')
    if (String(input.source).trim().startsWith('evidence:'))
      fail('INVALID_INPUT')
    Object.assign(item, manualFields(input))
    delete item.assignedReviewer
    delete item.appeal
    delete item.appealExcluded
    delete item.amount
    item.version++
    item.state = 'pending'
    item.reviewer = ''
    item.note = ''
    resetPermissions(item)
    return ''
  }
  if (action === 'verify' || action === 'changes' || action === 'decline') {
    if (
      item.state !== 'pending' &&
      !(action === 'changes' && item.state === 'verified')
    )
      fail('INVALID_STATE')
    if (action === 'verify') {
      checkDependencies(db, item.id, input.revision)
      requireCosign(db, item, actor.id, input.booking, input.revision)
    }
    item.note =
      action === 'changes' || (action === 'decline' && input.note)
        ? text(input.note, 600)
        : ''
    if (item.note) assertPublicText(item.note)
    if (item.appeal) item.appealExcluded = item.appeal.priorReviewerId
    delete item.appeal
    item.reviewer = actor.name
    item.state =
      action === 'verify'
        ? 'verified'
        : action === 'changes'
          ? 'changes'
          : 'declined'
    resetPermissions(item)
    return item.note
  }
  if (item.state !== 'verified') fail('INVALID_STATE')
  switch (action) {
    case 'grant':
      if (item.granted) fail('INVALID_STATE')
      item.granted = true
      break
    case 'revoke':
      if (!item.granted) fail('INVALID_STATE')
      item.granted = false
      item.shared = false
      break
    case 'confirm':
      if (item.confirmed) fail('INVALID_STATE')
      item.confirmed = true
      break
    case 'withdraw':
      if (!item.confirmed) fail('INVALID_STATE')
      item.confirmed = false
      item.shared = false
      break
    case 'share':
      if (!item.granted || !item.confirmed || item.shared) fail('INVALID_STATE')
      assertPublicText(item.author)
      item.shared = true
      break
    case 'unshare':
      if (!item.shared) fail('INVALID_STATE')
      item.shared = false
      break
    case 'export':
      if (!privateCredential(item)) fail('INVALID_STATE')
      assertPublicText(item.author)
      break
    default:
      fail('INVALID_INPUT')
  }
  return ''
}

// The caller checks workspace membership and runs this operation in the same
// write transaction as the session and current authority checks.
export function work(
  db: DatabaseSync,
  actor: Actor,
  action: string,
  input: Input,
): WorkResult {
  if (!active(db, actor)) fail('FORBIDDEN')
  if (!canReview(actor) && actor.role !== 'member') fail('FORBIDDEN')
  if (!input || Array.isArray(input) || typeof input !== 'object')
    fail('INVALID_INPUT')
  if (![...independent, ...own, 'create'].includes(action))
    fail('INVALID_INPUT')
  if (
    independent.includes(action) &&
    !canReview(actor) &&
    effectiveScopes(db, actor).review === '[]'
  )
    fail('FORBIDDEN')
  const pilotRevision = checkPublication(db, action, input.pilotRevision)
  const requestId =
    input.requestId === undefined ? null : text(input.requestId, 100)
  if (requestId && !/^[A-Za-z0-9._:-]+$/.test(requestId)) fail('INVALID_INPUT')
  // Keep only a fingerprint of the retry payload, never a second copy of private evidence.
  const fingerprint = requestId
    ? createHash('sha256')
        .update(
          JSON.stringify([
            action,
            ...(pilotRevision ? [pilotRevision] : []),
            Object.keys(input)
              .sort()
              .map((k) => [k, input[k]]),
          ]),
        )
        .digest('hex')
    : null
  function remember(result: WorkResult) {
    if (requestId) {
      db.prepare(
        'INSERT INTO work_retries(actor,request_id,fingerprint,item,version) VALUES(?,?,?,?,?)',
      ).run(actor.id, requestId, fingerprint, result.id, result.version)
    }
    return result
  }
  if (requestId) {
    const entry = db
      .prepare(
        'SELECT item,version,fingerprint FROM work_retries WHERE actor=? AND request_id=?',
      )
      .get(actor.id, requestId)
    if (entry) {
      const current = accessible(db, actor, String(entry.item))
      if (entry.fingerprint !== fingerprint) fail('CONFLICT')
      if (
        (independent.includes(action) || action === 'appeal') &&
        current.version !== entry.version
      )
        fail('STALE_VERSION')
      if (independent.includes(action))
        checkAppealReviewer(current, actor, action)
      const result: WorkResult = {
        id: String(entry.item),
        version: Number(entry.version),
      }
      if (action === 'share') assertPublicText(current.author)
      // Never cache or replay a revoked credential. Reauthorize against the current row.
      if (action === 'export') {
        apply(db, current, actor, 'export', input)
        result.credential = privateCredential(current)
      }
      return result
    }
  }
  const at = new Date().toISOString()
  let item: RecordData
  let wasVerified = false
  let note = ''
  if (action === 'create') {
    const projectId = projectChoice(db, actor, input.projectId)
    if (String(input.source).trim().startsWith('evidence:'))
      fail('INVALID_INPUT')
    item = {
      id: randomUUID(),
      authorId: actor.id,
      author: actor.name,
      ...manualFields(input),
      ...(projectId ? { projectId } : {}),
      version: 1,
      state: 'pending',
      reviewer: '',
      note: '',
      confirmed: false,
      granted: false,
      shared: false,
      updated: at,
    }
  } else {
    item = accessible(db, actor, text(input.id, 100))
    wasVerified = item.state === 'verified'
    if (
      input.projectId !== undefined &&
      input.projectId !== (item.projectId ?? '')
    )
      fail('INVALID_INPUT')
    if (independent.includes(action) && action !== 'revoke') {
      requireAuthority(db, actor.id, item)
      requireMember(db, item.authorId, item.projectId)
    }
    const role = projectRole(db, actor, item.projectId)
    if (!role || role === 'viewer') fail('NOT_FOUND')
    note = apply(db, item, { ...actor, role }, action as WorkAction, input)
    item.updated = at
    if (action === 'appeal' && item.linked) reopenNomination(db, item)
  }
  if (action === 'create' || action === 'revise') {
    const match = db
      .prepare(
        `SELECT data FROM work_items WHERE author=? AND source=? AND contribution_role=? AND id<>?
          AND coalesce(json_extract(data,'$.projectId'),'')=?`,
      )
      .get(item.authorId, item.source, item.role, item.id, item.projectId ?? '')
    if (match) {
      const existing: RecordData = JSON.parse(String(match.data))
      if (
        action === 'create' &&
        existing.state !== 'expired' &&
        existing.title === item.title &&
        existing.evidence === item.evidence
      ) {
        return remember({ id: existing.id, version: existing.version })
      }
      fail('CONFLICT')
    }
  }
  const role = projectRole(db, actor, item.projectId)
  if (!role) fail('NOT_FOUND')
  persistTransition(
    db,
    item,
    { ...actor, role },
    action as WorkAction,
    note,
    wasVerified,
  )
  const result: WorkResult = { id: item.id, version: item.version }
  if (action === 'export') result.credential = privateCredential(item)
  return remember(result)
}

const system = { id: 'system', name: 'System', role: 'system' } as const

// The caller holds the workspace write transaction. Keep assignments, appeal
// exclusions, evidence and amount intact. The new version invalidates old
// decisions and reservations, and the event changes the status pass anchor.
export function reopenDependencies(db: DatabaseSync, changed?: string) {
  const stale = staleApprovals(db, changed)
  const at = new Date().toISOString()
  for (const id of stale) {
    const item = load(db, id)
    if (!Number.isSafeInteger(item.version + 1)) fail('INVALID_STATE')
    item.version++
    item.updated = at
    item.state = 'pending'
    if (item.assignedReviewer === item.appealExcluded)
      delete item.assignedReviewer
    item.reviewer = ''
    item.note = ''
    resetPermissions(item)
    persistEvent(db, item, system, 'dependencyReopen', '')
  }
  // Releasing the hold alone would allow a delayed reserve retry to rebook
  // it once the prerequisite becomes verified again. Advance history as well.
  const holds = blockedHolds(db)
  for (const id of holds) {
    const item = load(db, id)
    releaseDependencyHold(db, id)
    item.updated = at
    persistEvent(db, item, system, 'dependencyRelease', '')
  }
  return stale.size > 0 || holds.length > 0
}

function persistTransition(
  db: DatabaseSync,
  item: RecordData,
  actor: Actor,
  action: WorkAction,
  note: string,
  wasVerified: boolean,
) {
  if (!wasVerified || item.state === 'verified')
    return persistEvent(db, item, actor, action, note)
  db.exec('SAVEPOINT reopen_dependencies')
  try {
    persistEvent(db, item, actor, action, note)
    reopenDependencies(db, item.id)
    db.exec('RELEASE reopen_dependencies')
  } catch (error) {
    db.exec('ROLLBACK TO reopen_dependencies; RELEASE reopen_dependencies')
    throw error
  }
}

export function persistEvent(
  db: DatabaseSync,
  item: RecordData,
  actor: Actor | typeof system,
  action: WorkAction,
  note: string,
) {
  if (action === 'create') {
    db.prepare('INSERT INTO work_items(id,data) VALUES(?,?)').run(
      item.id,
      JSON.stringify(item),
    )
  } else {
    db.prepare('UPDATE work_items SET data=? WHERE id=?').run(
      JSON.stringify(item),
      item.id,
    )
  }
  const event: WorkEvent = {
    action,
    actor: actor.name,
    version: item.version,
    at: item.updated,
    note,
  }
  const revision =
    action === 'create' || action === 'revise' || action === 'expireEvidence'
      ? JSON.stringify(item)
      : null
  db.prepare(
    'INSERT INTO work_history(item,actor,actor_role,event,revision) VALUES(?,?,?,?,?)',
  ).run(item.id, actor.id, actor.role, JSON.stringify(event), revision)
}

// Called inside the owner's membership transaction, after project detachment.
// A reset changes permissions and history, never the verified evidence.
export function resetWorkspaceAccess(
  db: DatabaseSync,
  admin: Actor,
  accountId: string,
) {
  if (admin.role !== 'owner' || admin.id === accountId || !active(db, admin))
    fail('FORBIDDEN')
  const rows = db
    .prepare(
      `SELECT data FROM work_items WHERE author=? AND (
      json_extract(data,'$.shared')=1 OR json_extract(data,'$.granted')=1
      OR json_extract(data,'$.confirmed')=1)`,
    )
    .all(accountId)
  const at = new Date().toISOString()
  for (const row of rows) {
    const item: RecordData = JSON.parse(String(row.data))
    resetPermissions(item)
    item.updated = at
    persistEvent(db, item, admin, 'workspaceAccess', '')
  }
  // Keep consumed request IDs unusable, even after fresh authorization.
  db.prepare(
    "UPDATE work_retries SET fingerprint='revoked' WHERE actor=? AND fingerprint<>'revoked'",
  ).run(accountId)
  if (
    db
      .prepare(
        "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='status_passes'",
      )
      .get()
  )
    db.prepare(
      'DELETE FROM status_passes WHERE item IN (SELECT id FROM work_items WHERE author=?)',
    ).run(accountId)
}

// A narrower publication-only operation preserves private credential rights.
export function unpublishDeparting(
  db: DatabaseSync,
  admin: Actor,
  accountId: string,
) {
  if (admin.role !== 'owner' || admin.id === accountId) fail('FORBIDDEN')
  db.exec('SAVEPOINT unpublish_departing')
  try {
    const rows = db
      .prepare(
        "SELECT data FROM work_items WHERE author=? AND json_extract(data,'$.shared')=1",
      )
      .all(accountId)
    const at = new Date().toISOString()
    for (const row of rows) {
      const item: RecordData = JSON.parse(String(row.data))
      item.shared = false
      item.updated = at
      persistEvent(db, item, admin, 'unshare', '')
    }
    db.exec('RELEASE unpublish_departing')
  } catch (error) {
    db.exec('ROLLBACK TO unpublish_departing; RELEASE unpublish_departing')
    throw error
  }
}

// Only the nomination state machine calls this helper. No request-supplied
// source, grant, identity or retry ID is accepted here.
export function createFromEvidence(
  db: DatabaseSync,
  actor: Actor,
  proposal: {
    title: string
    role: WorkRole
    nominationId: string
    projectId?: string
  },
): string {
  if (actor.role !== 'member' && actor.role !== 'reviewer') fail('FORBIDDEN')
  assertPublicText(proposal.title)
  const role = projectRole(db, actor, proposal.projectId)
  if (role !== 'member' && role !== 'reviewer') fail('FORBIDDEN')
  const item: RecordData = {
    ...(proposal.projectId ? { projectId: proposal.projectId } : {}),
    id: randomUUID(),
    authorId: actor.id,
    author: actor.name,
    linked: true,
    ...fields({
      title: proposal.title,
      role: proposal.role,
      source: 'evidence:' + randomUUID(),
      evidence: proposal.title,
    }),
    version: 1,
    state: 'pending',
    reviewer: '',
    note: '',
    granted: false,
    shared: false,
    confirmed: false,
    updated: new Date().toISOString(),
  }
  persistEvent(db, item, { ...actor, role }, 'create', '')
  return item.id
}

export function invalidateEvidence(
  db: DatabaseSync,
  actor: Actor,
  itemId: string,
): void {
  if (actor.role !== 'owner') fail('FORBIDDEN')
  const item = load(db, itemId)
  if (!item.linked) fail('INVALID_STATE')
  if (item.state === 'expired') return
  const wasVerified = item.state === 'verified'
  item.state = 'expired'
  delete item.assignedReviewer
  delete item.appeal
  delete item.appealExcluded
  item.version++
  item.updated = new Date().toISOString()
  item.note = ''
  item.reviewer = ''
  resetPermissions(item)
  persistTransition(db, item, actor, 'expireEvidence', '', wasVerified)
}
