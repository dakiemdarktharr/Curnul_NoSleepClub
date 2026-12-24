import type { DatabaseSync } from 'node:sqlite'
import type { SopRule, SopRules, WorkspaceData } from '../shared/session.js'
import { planSop, retainSopWindows, type SopTicket } from './planSop.js'
import { sopScheduler, type ScheduleInput } from './sopSchedule.js'
import { pairDeclineIndex } from './pairDeclines.js'
import type { Actor, Item, WorkRole } from '../shared/work.js'

export type Authority = {
  uid: string
  role: WorkRole
  limit: number
  expires: number
  checkedAt?: number
  maxAgeHours?: number
}

const defaultAge = 720
const maxAge = 8760

function grantColumns(db: DatabaseSync) {
  return new Set(
    db
      .prepare("SELECT name FROM pragma_table_info('project_authorities')")
      .all()
      .map((row) => row.name),
  )
}

// Leave old rows unchecked until an owner actually changes or rechecks them.
function migrateGrants(db: DatabaseSync) {
  const columns = grantColumns(db)
  for (const name of ['checked_at', 'max_age_hours'])
    if (!columns.has(name))
      db.exec(`ALTER TABLE project_authorities ADD COLUMN ${name} INTEGER`)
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
    checked_at INTEGER, max_age_hours INTEGER,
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
      `SELECT * FROM project_authorities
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
      ...(row.checked_at != null && { checkedAt: Number(row.checked_at) }),
      ...(row.max_age_hours != null && {
        maxAgeHours: Number(row.max_age_hours),
      }),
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
): Authority | undefined {
  const { role, limit, expires, recheck } = input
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
    !Number.isSafeInteger(expires) ||
    (recheck !== undefined && typeof recheck !== 'boolean')
  )
    throw Error('INVALID_INPUT')
  const now = Date.now()
  if (
    limit === 0
      ? expires !== 0
      : expires <= now || expires > now + 365 * 86400000
  )
    throw Error('INVALID_INPUT')
  if (limit === 0) {
    const deleted = db
      .prepare(
        'DELETE FROM project_authorities WHERE project_id=? AND uid=? AND role=?',
      )
      .run(projectId, uid, role)
    return deleted.changes ? { uid, role, limit, expires } : undefined
  }
  const previous = db
    .prepare(
      'SELECT * FROM project_authorities WHERE project_id=? AND uid=? AND role=?',
    )
    .get(projectId, uid, role)
  const age =
    input.maxAgeHours === undefined
      ? (previous?.max_age_hours ?? defaultAge)
      : input.maxAgeHours
  if (
    typeof age !== 'number' ||
    !Number.isInteger(age) ||
    age < 1 ||
    age > maxAge
  )
    throw Error('INVALID_INPUT')
  if (
    !recheck &&
    previous?.amount_limit === limit &&
    previous.expires === expires &&
    (input.maxAgeHours === undefined || previous.max_age_hours === age)
  )
    return
  migrateGrants(db)
  db.prepare(
    `INSERT INTO project_authorities(project_id,uid,role,amount_limit,expires,checked_at,max_age_hours) VALUES(?,?,?,?,?,?,?)
     ON CONFLICT(project_id,uid,role) DO UPDATE SET amount_limit=excluded.amount_limit,expires=excluded.expires,
     checked_at=excluded.checked_at,max_age_hours=excluded.max_age_hours`,
  ).run(projectId, uid, role, limit, expires, now, age)
  return { uid, role, limit, expires, checkedAt: now, maxAgeHours: age }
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

// Shared by write checks and read-only projections, including old snapshots.
function grantDeadline(db: DatabaseSync, now: number) {
  const columns = grantColumns(db)
  return columns.has('checked_at') && columns.has('max_age_hours')
    ? `CASE WHEN typeof(g.checked_at)='integer' AND g.checked_at BETWEEN 1 AND ${now}
    AND typeof(g.max_age_hours)='integer' AND g.max_age_hours BETWEEN 1 AND ${maxAge}
    THEN min(g.expires, g.checked_at + g.max_age_hours * 3600000) END`
    : 'NULL'
}

function freshGrant(db: DatabaseSync, through?: '?' | 's.start+1800000') {
  const now = Date.now()
  const deadline = grantDeadline(db, now)
  // Integer milliseconds: still active now and valid through the slot end.
  return through
    ? `${deadline}>=max(${now + 1}, ${through})`
    : `${deadline}>${now}`
}

// Role and membership checks are still required by the caller.
export function requireAuthority(
  db: DatabaseSync,
  uid: string,
  item: Pick<Item, 'projectId' | 'amount' | 'role'>,
  through = 0,
) {
  if (!item.projectId || !isControlled(db, item.projectId)) return
  if (
    typeof item.amount !== 'number' ||
    !Number.isSafeInteger(item.amount) ||
    item.amount <= 0 ||
    !db
      .prepare(
        `SELECT 1 FROM project_authorities g WHERE project_id=? AND uid=? AND role=? AND amount_limit>=? AND ${freshGrant(db, '?')}`,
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
        AND ${freshGrant(db, booking ? 's.start+1800000' : undefined)}))`
}

export function assignmentConflict(
  item: Pick<Item, 'authorId' | 'state' | 'appeal' | 'appealExcluded'>,
  reviewer: string,
) {
  if (reviewer === item.authorId) return 'SELF_REVIEW'
  if (
    reviewer === item.appeal?.priorReviewerId ||
    (item.state === 'pending' && reviewer === item.appealExcluded)
  )
    return 'FORBIDDEN'
}

// Use only the owner's visible pending items and effective project roles.
// Eligibility is independent of the separate simulation of future bookings.
export function projectSopQueue(
  db: DatabaseSync,
  data: Pick<
    WorkspaceData,
    | 'actor'
    | 'members'
    | 'projects'
    | 'items'
    | 'suspendedReviewerIds'
    | 'sopPlan'
    | 'pairs'
    | 'pairDeclines'
  > &
    ScheduleInput,
  rules?: SopRules,
) {
  if (data.actor.role !== 'owner') return
  const tickets: {
    amount: number
    ticket: Omit<SopTicket, 'demand'>
    truncated: Record<1 | 2, boolean>
  }[] = []
  const paired = new Set(data.pairs?.map((pair) => pair.item))
  const solve = (rule: SopRule) => {
    let limited = false
    const result = planSop(
      tickets.map(({ amount, ticket, truncated }): SopTicket => {
        const demand =
          paired.has(ticket.id) ||
          (rule.op === '≥' ? amount >= rule.value : amount > rule.value)
            ? 2
            : 1
        limited ||= truncated[demand]
        return { ...ticket, demand }
      }),
    )
    if (limited) result.complete = false
    return result
  }
  function publish() {
    if (rules)
      data.sopPlan = {
        rules,
        before: solve(rules.before),
        after: solve(rules.after),
      }
  }
  const controlled = new Map(
    data.projects.filter((p) => p.controlled).map((p) => [p.id, p]),
  )
  if (!controlled.size) return publish()
  for (const project of controlled.values()) {
    project.sopQueue = []
    delete project.sopRefreshAt
  }
  const now = Date.now()
  const ticketCount = rules
    ? data.items.filter(
        (i) =>
          i.state === 'pending' &&
          i.projectId &&
          controlled.has(i.projectId) &&
          i.amount,
      ).length
    : 0
  const { publicRows, excluded } = pairDeclineIndex(db, now)
  if (publicRows.length) {
    const visible = new Set(
      data.items
        .filter(
          (i) =>
            i.state === 'pending' && i.projectId && controlled.has(i.projectId),
        )
        .map((i) => i.id),
    )
    const declines = publicRows.filter((d) => visible.has(d.item))
    if (declines.length) data.pairDeclines = declines
  }
  const schedule = sopScheduler(data, now, excluded)
  const active = new Set(data.members.map((m) => m.id))
  const suspended = new Set(data.suspendedReviewerIds)
  const grants = new Map<
    string,
    Map<string, { limit: number; deadline: number }>
  >()
  for (const row of db
    .prepare(
      `
    SELECT * FROM (
      SELECT project_id, uid, role, amount_limit, ${grantDeadline(db, now)} AS deadline
      FROM project_authorities g
    ) WHERE deadline > ?
  `,
    )
    .iterate(now)) {
    const project = controlled.get(String(row.project_id))
    const uid = String(row.uid)
    if (
      project?.memberRoles?.[uid] !== 'reviewer' ||
      !active.has(uid) ||
      suspended.has(uid)
    )
      continue
    const key = project.id + '/' + row.role
    const limits = grants.get(key) ?? new Map()
    limits.set(uid, {
      limit: Number(row.amount_limit),
      deadline: Number(row.deadline),
    })
    grants.set(key, limits)
  }
  for (const item of data.items) {
    if (item.state !== 'pending' || !item.projectId) continue
    const project = controlled.get(item.projectId)
    if (!project?.sopQueue) continue
    const { id, amount, authorId } = item
    if (amount === undefined || !Number.isSafeInteger(amount) || amount <= 0) {
      project.sopQueue.push({ id, amount: null, eligible: null })
      continue
    }
    const eligible = new Map<string, number>()
    const role = project.memberRoles?.[authorId]
    if (
      active.has(authorId) &&
      (authorId === data.actor.id || role === 'member' || role === 'reviewer')
    ) {
      const limits = grants.get(project.id + '/' + item.role)
      for (const [uid, grant] of limits ?? []) {
        if (grant.limit >= amount && !assignmentConflict(item, uid))
          eligible.set(uid, grant.deadline)
      }
    }
    const windows: SopTicket['windows'] | undefined = rules ? [] : undefined
    project.sopQueue.push({
      id,
      amount,
      eligible: eligible.size,
      schedule: schedule(project, item, eligible, windows),
    })
    if (windows) {
      const reduced = retainSopWindows(windows, ticketCount)
      tickets.push({
        truncated: reduced.truncated,
        amount,
        ticket: {
          id,
          ...(item.assignedReviewer && { primary: item.assignedReviewer }),
          windows: reduced.kept,
        },
      })
    }
  }
  publish()
}
