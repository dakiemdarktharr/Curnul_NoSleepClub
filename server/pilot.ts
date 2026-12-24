import type { DatabaseSync } from 'node:sqlite'
import type { Actor, Item } from '../shared/work.js'
import { persistEvent } from './work.js'
import {
  organizationApprovers,
  pinLegacyWorkspace,
  sessionAllowed,
} from './federation.js'

type Guard = {
  organization?: true
  roster: string[]
  retired: string[]
  pendingUntil: number | null
}

// NULL means a legacy or solo lock. An empty roster still requires approval.
function decodeGuard(value: unknown): Guard | null {
  if (value == null) return null
  try {
    const guard = JSON.parse(String(value))
    const { roster, retired, pendingUntil, organization } = guard
    if (
      (organization === undefined || organization === true) &&
      Array.isArray(roster) &&
      Array.isArray(retired) &&
      [...roster, ...retired].every((id) => typeof id === 'string' && id) &&
      new Set([...roster, ...retired]).size ===
        roster.length + retired.length &&
      (pendingUntil === null ||
        (Number.isSafeInteger(pendingUntil) && pendingUntil > 0))
    )
      return {
        roster,
        retired,
        pendingUntil,
        ...(organization && { organization: true as const }),
      }
  } catch {
    // A malformed guard must never be interpreted as a solo lock.
  }
  throw Error('INVALID_STATE')
}

function state(db: DatabaseSync) {
  if (
    !db
      .prepare(
        "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='workspace_pilot'",
      )
      .get()
  )
    return { locked: false, revision: 0, guard: null }
  const row = db.prepare('SELECT * FROM workspace_pilot WHERE id=1').get()
  if (
    !row ||
    (row.locked !== 0 && row.locked !== 1) ||
    typeof row.revision !== 'number' ||
    !Number.isSafeInteger(row.revision) ||
    row.revision < 0
  )
    throw Error('INVALID_STATE')
  const guard = decodeGuard(row.guard)
  if (guard && !row.locked) throw Error('INVALID_STATE')
  return { locked: row.locked === 1, revision: row.revision, guard }
}

export function pilot(db: DatabaseSync) {
  const { locked, revision } = state(db)
  return { locked, revision }
}

function reviewerIds(db: DatabaseSync) {
  return db
    .prepare(
      "SELECT id FROM accounts WHERE enabled=1 AND role='reviewer' ORDER BY id",
    )
    .all()
    .map((row) => String(row.id))
}

function activeReviewers(db: DatabaseSync) {
  return reviewerIds(db).filter((id) =>
    sessionAllowed(db, { id, role: 'reviewer', name: '' }),
  )
}

function activeActor(db: DatabaseSync, actor: Actor) {
  return (
    !!db
      .prepare('SELECT 1 FROM accounts WHERE id=? AND role=? AND enabled=1')
      .get(actor.id, actor.role) && sessionAllowed(db, actor)
  )
}

export function pilotView(db: DatabaseSync, actor: Actor, workspace?: string) {
  const { locked, revision, guard } = state(db)
  const base = { pilot: { locked, revision } }
  if (actor.role !== 'owner' && actor.role !== 'reviewer') return base
  const designated = organizationApprovers(db, workspace, guard?.organization)
  if (!guard && designated === undefined) return base
  if (!activeActor(db, actor)) return base
  const organization = guard?.organization || designated !== undefined
  const upgrade = locked && organization && !guard?.organization
  const ownerInfo =
    actor.role === 'owner' && organization
      ? {
          pilotOrganization: true as const,
          pilotCandidates: (designated ?? []).filter(
            (id) => !guard?.retired.includes(id),
          ).length,
          ...(upgrade && { pilotUpgrade: true as const }),
        }
      : {}
  // Never offer a decision on a request issued under a weaker policy.
  if (!guard || upgrade) return { ...base, ...ownerInfo }
  const active = organization ? (designated ?? []) : activeReviewers(db)
  const eligible = active.filter((id) => guard.roster.includes(id))
  if (actor.role !== 'owner' && !eligible.includes(actor.id)) return base
  return {
    ...base,
    ...ownerInfo,
    pilotReview: {
      ...(organization && { organization: true as const }),
      eligible: eligible.length,
      pendingUntil:
        guard.pendingUntil && guard.pendingUntil > Date.now()
          ? guard.pendingUntil
          : null,
    },
  }
}

export function pilotReview(db: DatabaseSync, actor: Actor) {
  const view = pilotView(db, actor)
  return 'pilotReview' in view ? view.pilotReview : undefined
}

function writeState(
  db: DatabaseSync,
  current: number,
  locked: boolean,
  guard: Guard | null,
) {
  const revision = current + 1
  if (!Number.isSafeInteger(revision)) throw Error('INVALID_STATE')
  db.exec(`CREATE TABLE IF NOT EXISTS workspace_pilot(
    id INTEGER PRIMARY KEY CHECK(id=1),
    locked INTEGER NOT NULL CHECK(locked IN (0,1)),
    revision INTEGER NOT NULL, guard TEXT
  ) STRICT`)
  if (
    !db
      .prepare(
        "SELECT 1 FROM pragma_table_info('workspace_pilot') WHERE name='guard'",
      )
      .get()
  )
    db.exec('ALTER TABLE workspace_pilot ADD COLUMN guard TEXT')
  db.prepare(
    `INSERT INTO workspace_pilot(id,locked,revision,guard) VALUES(1,?,?,?)
    ON CONFLICT(id) DO UPDATE SET locked=excluded.locked,revision=excluded.revision,guard=excluded.guard`,
  ).run(Number(locked), revision, guard ? JSON.stringify(guard) : null)
  return revision
}

// Run inside the same write transaction as the role change, so promotion
// cannot revive a former reviewer's approval rights for this lock.
export function retirePilotReviewer(db: DatabaseSync, id: string) {
  const { revision, guard } = state(db)
  if (!guard?.roster.includes(id)) return
  guard.roster = guard.roster.filter((uid) => uid !== id)
  guard.retired.push(id)
  guard.pendingUntil = null
  return writeState(db, revision, true, guard)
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
  workspace?: string,
) {
  db.exec('SAVEPOINT change_pilot')
  try {
    if (actor.role !== 'owner' || !activeActor(db, actor))
      throw Error('FORBIDDEN')
    const { locked, revision, requireReview, requireOrganization } = input
    if (
      typeof locked !== 'boolean' ||
      (requireReview !== undefined && typeof requireReview !== 'boolean') ||
      (requireOrganization !== undefined &&
        typeof requireOrganization !== 'boolean') ||
      typeof revision !== 'number' ||
      !Number.isSafeInteger(revision) ||
      revision < 0
    )
      throw Error('INVALID_INPUT')
    const previous = state(db)
    if (previous.revision !== revision) throw Error('STALE_VERSION')
    const designated = organizationApprovers(
      db,
      workspace,
      previous.guard?.organization,
    )
    const organization =
      designated !== undefined || requireOrganization === true
    const upgrade =
      locked && previous.locked && organization && !previous.guard?.organization
    if (previous.locked === locked && !upgrade) {
      db.exec('RELEASE change_pilot')
      return
    }
    if (!locked && (previous.guard || organization)) throw Error('FORBIDDEN')
    if (locked && organization && workspace) pinLegacyWorkspace(db, workspace)
    const retired = previous.guard?.retired ?? []
    const roster = organization
      ? (designated ?? []).filter((id) => !retired.includes(id))
      : locked
        ? reviewerIds(db)
        : []
    const guard: Guard | null =
      locked && (organization || roster.length || requireReview)
        ? {
            roster,
            retired,
            pendingUntil: null,
            ...(organization && { organization: true as const }),
          }
        : null
    const eligible = organization
      ? roster.length
      : guard
        ? activeReviewers(db).length
        : 0
    writeState(db, revision, locked, guard)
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
    return {
      locked,
      revision: revision + 1,
      cleared,
      ...(guard && { guarded: true, eligible }),
      ...(organization && { organization: true }),
      ...(upgrade && { upgrade: true }),
    }
  } catch (error) {
    db.exec('ROLLBACK TO change_pilot; RELEASE change_pilot')
    throw error
  }
}

const decisionFields = new Set([
  'action',
  'actorId',
  'sessionTag',
  'decision',
  'revision',
])

export function pilotDecision(
  db: DatabaseSync,
  actor: Actor,
  input: Record<string, unknown>,
  workspace?: string,
) {
  db.exec('SAVEPOINT pilot_decision')
  try {
    const { revision, decision } = input
    if (
      Object.keys(input).some((key) => !decisionFields.has(key)) ||
      typeof revision !== 'number' ||
      !Number.isSafeInteger(revision) ||
      revision < 0 ||
      (decision !== 'request' &&
        decision !== 'cancel' &&
        decision !== 'replace' &&
        decision !== 'approve' &&
        decision !== 'decline')
    )
      throw Error('INVALID_INPUT')
    const review = decision === 'approve' || decision === 'decline'
    if (
      actor.role !== (review ? 'reviewer' : 'owner') ||
      !activeActor(db, actor)
    )
      throw Error('FORBIDDEN')
    const current = state(db)
    if (current.revision !== revision) throw Error('STALE_VERSION')
    const { guard } = current
    const designated = organizationApprovers(db, workspace, guard?.organization)
    if (current.locked && designated !== undefined && !guard?.organization)
      throw Error('FORBIDDEN')
    if (!guard) throw Error('INVALID_STATE')
    const active = guard.organization ? (designated ?? []) : activeReviewers(db)
    const eligible = active.filter((id) => guard.roster.includes(id))
    if (review && !eligible.includes(actor.id)) throw Error('FORBIDDEN')
    const now = Date.now()
    const pending = guard.pendingUntil !== null && guard.pendingUntil > now
    if (decision === 'replace') {
      if (eligible.length) throw Error('INVALID_STATE')
      guard.retired.push(...guard.roster)
      guard.roster = active.filter((id) => !guard.retired.includes(id))
      if (!guard.roster.length) throw Error('INVALID_STATE')
      guard.pendingUntil = null
    } else if (decision === 'request') {
      if (pending || !eligible.length) throw Error('INVALID_STATE')
      guard.pendingUntil = now + 86400000
    } else {
      if (!pending) throw Error('INVALID_STATE')
      guard.pendingUntil = null
    }
    const locked = decision !== 'approve'
    const next = writeState(db, revision, locked, locked ? guard : null)
    db.exec('RELEASE pilot_decision')
    return {
      decision,
      locked,
      revision: next,
      ...(guard.organization && { organization: true }),
    }
  } catch (error) {
    db.exec('ROLLBACK TO pilot_decision; RELEASE pilot_decision')
    throw error
  }
}
