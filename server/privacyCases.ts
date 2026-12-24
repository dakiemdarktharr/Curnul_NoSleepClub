import { createHmac, timingSafeEqual } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { PrivacyCase, RevisionPrivacy } from '../shared/revisionPrivacy.js'
import type { Actor, Item } from '../shared/work.js'
import { sessionAllowed } from './federation.js'
import { projectRole } from './projects.js'
import { hasPrivacyDeadline } from './reopenPrivacy.js'
import { revisionPrivacy, scanRevisionFindings } from './revisionPrivacy.js'

function caseToken(cookie: string, entry: PrivacyCase, digest: string) {
  const { id, version, currentVersion, status, revision } = entry
  return createHmac('sha256', cookie)
    .update(
      JSON.stringify([
        'privacy-case-v1',
        id,
        version,
        currentVersion,
        digest,
        status,
        revision,
        ...(entry.dueAt === undefined ? [] : [entry.dueAt]),
      ]),
    )
    .digest('hex')
}

function isStatus(value: unknown): value is PrivacyCase['status'] {
  return (
    value === 'open' ||
    value === 'investigating' ||
    value === 'escalated' ||
    value === 'falseAlarm' ||
    value === 'assigned' ||
    value === 'acknowledged' ||
    value === 'closed'
  )
}

function integer(value: unknown, minimum: number): value is number {
  return (
    typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum
  )
}

// SQLite can store integers outside JavaScript's safe range. Normalize before
// Node decodes the row so a damaged deadline cannot break the whole workspace.
function caseColumns(db: DatabaseSync) {
  const deadline = hasPrivacyDeadline(db)
    ? "CASE WHEN due_at IS NULL THEN NULL WHEN typeof(due_at)='integer' AND due_at BETWEEN 1 AND 8640000000000000 THEN due_at ELSE -1 END"
    : 'NULL'
  return `item,version,digest,status,revision,${deadline} AS due_at`
}

function invalidDeadline(status: unknown, value: unknown) {
  return (
    value != null &&
    (status !== 'assigned' ||
      !integer(value, 1) ||
      value > 8_640_000_000_000_000)
  )
}

function hasCases(db: DatabaseSync) {
  return !!db
    .prepare(
      "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='privacy_cases'",
    )
    .get()
}

function eligibleAuthor(db: DatabaseSync, item: Item, cookie: string) {
  const author = db
    .prepare(
      "SELECT id,name,role FROM accounts WHERE id=? AND enabled=1 AND role IN ('member','reviewer')",
    )
    .get(item.authorId) as Actor | undefined
  if (!author || !sessionAllowed(db, author, cookie.slice(0, 20))) return
  const role = projectRole(db, author, item.projectId)
  if (role === 'member' || role === 'reviewer') return author
}

function assignable(status: PrivacyCase['status']) {
  return (
    status === 'open' || status === 'investigating' || status === 'escalated'
  )
}

function checkVersion(target: PrivacyCase, input: Record<string, unknown>) {
  const { token, currentVersion, revision } = input
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token))
    throw Error('INVALID_INPUT')
  if (
    target.changed ||
    target.currentVersion !== currentVersion ||
    target.revision !== revision ||
    !timingSafeEqual(
      Buffer.from(token, 'hex'),
      Buffer.from(target.token, 'hex'),
    ) ||
    !Number.isSafeInteger(target.revision + 1)
  )
    throw Error('STALE_VERSION')
}

export function privacyCases(
  db: DatabaseSync,
  actor: Actor,
  items: readonly Item[],
  input: Record<string, unknown>,
  cookie: string,
): { report: RevisionPrivacy; cases: PrivacyCase[] } {
  const { action, id, version, currentVersion, status, revision } = input
  const write = action === 'triagePrivacy'
  const allowed = ['action', 'actorId', 'sessionTag']
  let hours: number | undefined
  if (write && status === 'assigned' && Object.hasOwn(input, 'dueHours')) {
    const { dueHours } = input
    if (dueHours !== 24 && dueHours !== 48 && dueHours !== 72)
      throw Error('INVALID_INPUT')
    hours = dueHours
    allowed.push('dueHours')
  }
  if (write)
    allowed.push(
      'id',
      'version',
      'currentVersion',
      'status',
      'revision',
      'token',
    )
  if (
    (!write && action !== 'privacyCases') ||
    Object.keys(input).some((key) => !allowed.includes(key)) ||
    (write &&
      (typeof id !== 'string' ||
        !id ||
        !integer(version, 1) ||
        !integer(currentVersion, 1) ||
        !integer(revision, 0)))
  )
    throw Error('INVALID_INPUT')

  // A scan of an existing workspace must not create or migrate any tables.
  const saved = hasCases(db)
    ? db.prepare(
        `SELECT ${caseColumns(db)} FROM privacy_cases WHERE item=? AND version=?`,
      )
    : undefined
  const cases: PrivacyCase[] = []
  const eligible = new Set<string>()
  let target: PrivacyCase | undefined
  let targetDigest = ''
  const report = revisionPrivacy(
    db,
    actor,
    items,
    (item, snapshot, kinds, digest) => {
      const entry: PrivacyCase = {
        id: item.id,
        version: snapshot,
        currentVersion: item.version,
        kinds,
        status: 'open',
        revision: 0,
        token: '',
      }
      const decision = saved?.get(item.id, snapshot)
      if (decision) {
        // A changed snapshot cannot inherit a decision or be overwritten by a stale tab.
        if (
          decision.digest !== digest ||
          !isStatus(decision.status) ||
          invalidDeadline(decision.status, decision.due_at) ||
          !integer(decision.revision, 1)
        ) {
          entry.changed = true
          if (integer(decision.revision, 1)) entry.revision = decision.revision
        } else {
          entry.status = decision.status
          entry.revision = decision.revision
          if (entry.status === 'assigned' && integer(decision.due_at, 1))
            entry.dueAt = decision.due_at
        }
      }
      if (item.authorId !== actor.id && eligibleAuthor(db, item, cookie))
        eligible.add(item.id)
      entry.token = caseToken(cookie, entry, digest)
      cases.push(entry)
      if (item.id === id && snapshot === version) {
        target = entry
        targetDigest = digest
      }
    },
  )
  function ownerResult() {
    if (!report.unreadable)
      for (const entry of cases)
        if (
          !entry.changed &&
          eligible.has(entry.id) &&
          assignable(entry.status)
        )
          entry.canAssign = true
    return { report, cases }
  }
  if (!write) return ownerResult()
  if (!isStatus(status) || status === 'acknowledged')
    throw Error('INVALID_INPUT')
  if (report.unreadable || !target) throw Error('STALE_VERSION')
  checkVersion(target, input)
  if (status === 'closed' && target.status !== 'acknowledged')
    throw Error('INVALID_INPUT')
  if (
    target.status === status ||
    (status === 'assigned' && !assignable(target.status)) ||
    ((target.status === 'assigned' || target.status === 'closed') &&
      status !== 'open') ||
    (target.status === 'acknowledged' &&
      status !== 'open' &&
      status !== 'closed')
  )
    throw Error('INVALID_STATE')
  if (status === 'assigned' && !eligible.has(target.id))
    throw Error('FORBIDDEN')

  db.exec(`CREATE TABLE IF NOT EXISTS privacy_cases (
    item TEXT NOT NULL, version INTEGER NOT NULL, digest TEXT NOT NULL,
    status TEXT NOT NULL, revision INTEGER NOT NULL, PRIMARY KEY(item,version)
  )`)
  const dueAt = hours === undefined ? null : Date.now() + hours * 3_600_000
  const hasDeadline = hasPrivacyDeadline(db)
  if (dueAt !== null && !hasDeadline)
    db.exec('ALTER TABLE privacy_cases ADD COLUMN due_at INTEGER')
  const withDeadline = hasDeadline || dueAt !== null
  const result = db
    .prepare(
      `INSERT INTO privacy_cases(item,version,digest,status,revision${withDeadline ? ',due_at' : ''})
    VALUES (?,?,?,?,?${withDeadline ? ',?' : ''})
    ON CONFLICT(item,version) DO UPDATE SET status=excluded.status,revision=excluded.revision${withDeadline ? ',due_at=excluded.due_at' : ''}
    WHERE privacy_cases.digest=excluded.digest AND privacy_cases.revision=excluded.revision-1`,
    )
    .run(
      target.id,
      target.version,
      targetDigest,
      status,
      target.revision + 1,
      ...(withDeadline ? [dueAt] : []),
    )
  if (result.changes !== 1) throw Error('STALE_VERSION')
  target.status = status
  if (dueAt === null) delete target.dueAt
  else target.dueAt = dueAt
  target.revision++
  target.token = caseToken(cookie, target, targetDigest)
  return ownerResult()
}

function taskRows(
  db: DatabaseSync,
  actor: Actor,
  items: readonly Item[],
  cookie: string,
) {
  const tasks: { entry: PrivacyCase; digest: string }[] = []
  if ((actor.role !== 'member' && actor.role !== 'reviewer') || !hasCases(db))
    return tasks

  // Never scan the history of an item without a handoff for this author.
  const authored = items.filter((item) => item.authorId === actor.id)
  if (!authored.length) return tasks
  const rows = db
    .prepare(
      `SELECT ${caseColumns(db)} FROM privacy_cases
     WHERE item IN (SELECT value FROM json_each(?))
       AND status IN ('assigned','acknowledged')`,
    )
    .all(JSON.stringify(authored.map((item) => item.id)))
  const assigned = new Map<string, Map<number, (typeof rows)[number]>>()
  for (const row of rows) {
    if (typeof row.item !== 'string' || !integer(row.version, 1)) continue
    const versions = assigned.get(row.item) ?? new Map()
    versions.set(row.version, row)
    assigned.set(row.item, versions)
  }
  for (const item of authored) {
    const byVersion = assigned.get(item.id)
    if (!byVersion || eligibleAuthor(db, item, cookie)?.role !== actor.role)
      continue
    const start = tasks.length
    const report = scanRevisionFindings(
      db,
      [item],
      (_, version, kinds, digest) => {
        const row = byVersion.get(version)
        if (
          !row ||
          row.digest !== digest ||
          invalidDeadline(row.status, row.due_at) ||
          !integer(row.revision, 1) ||
          (row.status !== 'assigned' && row.status !== 'acknowledged')
        )
          return
        const entry: PrivacyCase = {
          id: item.id,
          version,
          currentVersion: item.version,
          kinds,
          status: row.status,
          revision: row.revision,
          token: '',
        }
        if (entry.status === 'assigned' && integer(row.due_at, 1))
          entry.dueAt = row.due_at
        entry.token = caseToken(cookie, entry, digest)
        tasks.push({ entry, digest })
      },
    )
    if (report.unreadable) tasks.length = start
  }
  return tasks
}

export function privacyTasks(
  db: DatabaseSync,
  actor: Actor,
  items: readonly Item[],
  cookie: string,
): PrivacyCase[] {
  return taskRows(db, actor, items, cookie).map(({ entry }) => entry)
}

export function ackPrivacy(
  db: DatabaseSync,
  actor: Actor,
  items: readonly Item[],
  input: Record<string, unknown>,
  cookie: string,
): void {
  if (actor.role !== 'member' && actor.role !== 'reviewer')
    throw Error('FORBIDDEN')
  const { action, id, version, currentVersion, revision } = input
  const allowed = [
    'action',
    'actorId',
    'sessionTag',
    'id',
    'version',
    'currentVersion',
    'revision',
    'token',
  ]
  if (
    action !== 'ackPrivacy' ||
    Object.keys(input).some((key) => !allowed.includes(key)) ||
    typeof id !== 'string' ||
    !id ||
    !integer(version, 1) ||
    !integer(currentVersion, 1) ||
    !integer(revision, 1)
  )
    throw Error('INVALID_INPUT')
  const item = items.find((row) => row.id === id)
  if (
    !item ||
    item.authorId !== actor.id ||
    eligibleAuthor(db, item, cookie)?.role !== actor.role
  )
    throw Error('FORBIDDEN')
  const task = taskRows(db, actor, [item], cookie).find(
    ({ entry }) => entry.version === version,
  )
  if (!task) throw Error('STALE_VERSION')
  checkVersion(task.entry, input)
  if (task.entry.status !== 'assigned') throw Error('INVALID_STATE')
  const result = db
    .prepare(
      `UPDATE privacy_cases SET status='acknowledged',revision=revision+1${hasPrivacyDeadline(db) ? ',due_at=NULL' : ''}
     WHERE item=? AND version=? AND digest=? AND status='assigned' AND revision=?`,
    )
    .run(id, version, task.digest, revision)
  if (result.changes !== 1) throw Error('STALE_VERSION')
}
