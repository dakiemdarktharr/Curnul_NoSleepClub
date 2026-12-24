import { createHash, createHmac } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { WorkspaceData } from '../shared/session.js'
import { caseRevision } from './cases.js'
import { organizationApprovers } from './federation.js'
import { pilotOrganization } from './organization.js'
import { trialRevision, trialStopped } from './trials.js'

// Equal-size changes to a designated roster must invalidate every reviewer
// preview. Key this input so the visible member list cannot be used to guess
// which subset was designated. Never expose the intermediate digest.
function rosterStamp(db: DatabaseSync, workspace: string) {
  const config = pilotOrganization(workspace)
  if (!config) return
  const ids = organizationApprovers(db, workspace, true) ?? []
  return createHmac('sha256', Buffer.from(config.flowKey, 'hex'))
    .update(
      JSON.stringify([
        'curnul:member-access:pilot-roster:v1',
        workspace,
        config.issuer,
        config.clientId,
        ids.sort(),
      ]),
    )
    .digest('hex')
}

// A single context for the entire reviewer pool. Even an uninvolved reviewer
// gets a fresh fingerprint when a blind judgment or a timed task changes.
function reviewerContext(db: DatabaseSync, data: WorkspaceData) {
  const tables = new Set(
    db
      .prepare("SELECT name FROM sqlite_schema WHERE type='table'")
      .all()
      .map((r) => r.name),
  )
  function count(
    table:
      | 'assessment_votes'
      | 'assessment_vote_archive'
      | 'assessment_locks'
      | 'trial_stops'
      | 'trial_releases',
  ) {
    if (!tables.has(table)) return 0
    const revision = table === 'trial_releases' ? trialRevision : caseRevision
    return Number(
      db
        .prepare(`SELECT count(*) AS n FROM ${table} WHERE revision=?`)
        .get(revision)!.n,
    )
  }
  const locked = count('assessment_locks') > 0
  const votes = count('assessment_votes')
  // Membership changes abandon active claims across all revisions. Retain
  // historical counts in the guard, but only display current work.
  const claims = tables.has('trial_claims')
    ? db
        .prepare(
          `SELECT count(*) AS total,
        count(*) FILTER(WHERE state='active') AS active,
        count(*) FILTER(WHERE state='abandoned') AS abandoned,
        count(*) FILTER(WHERE state='deferred') AS deferred,
        count(*) FILTER(WHERE state='closed') AS closed,
        count(*) FILTER(WHERE state='active' AND revision=?) AS currentActive
      FROM trial_claims`,
        )
        .get(trialRevision)
    : undefined
  const currentActive = Number(claims?.currentActive ?? 0)
  const stopped =
    count('trial_stops') > 0 || (currentActive > 0 && trialStopped(db))
  const unlockedVotes = locked ? 0 : votes
  const activeClaims = stopped ? 0 : currentActive
  const impact =
    unlockedVotes || activeClaims ? { unlockedVotes, activeClaims } : undefined
  return {
    impact,
    context: {
      locked,
      votes,
      // A replacement vote can restore the live count after offboarding.
      archived: count('assessment_vote_archive'),
      claims,
      released: count('trial_releases') > 0,
      stopped,
      pilot: data.pilot,
      organization: data.pilotOrganization,
      roster: data.pilotOrganization ? rosterStamp(db, data.code) : undefined,
      upgrade: data.pilotUpgrade,
      candidates: data.pilotCandidates,
      eligible: data.pilotReview?.eligible,
      pendingUntil: data.pilotReview?.pendingUntil,
    },
  }
}

// The role alone cannot distinguish a round trip back to the same role.
// Increment in the membership transaction, including for legacy callers.
export function advanceAccess(db: DatabaseSync, uid: string) {
  db.exec(`CREATE TABLE IF NOT EXISTS workspace_access (
    uid TEXT PRIMARY KEY, revision INTEGER NOT NULL CHECK(revision BETWEEN 1 AND 9007199254740991)
  ) STRICT`)
  db.prepare(
    `INSERT INTO workspace_access(uid,revision) VALUES(?,1)
    ON CONFLICT(uid) DO UPDATE SET revision=revision+1`,
  ).run(uid)
}

// Use the same ordered, server-built snapshot for the owner confirmation and
// its precondition check. Exclude evidence, sessions and audit history.
export function memberAccess(db: DatabaseSync, data: WorkspaceData) {
  if (data.actor.role !== 'owner') throw Error('FORBIDDEN')
  const { context, impact } = reviewerContext(db, data)
  const revisions = new Map<string, number>()
  if (
    db
      .prepare(
        "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='workspace_access'",
      )
      .get()
  )
    for (const row of db
      .prepare('SELECT uid,revision FROM workspace_access')
      .iterate())
      revisions.set(String(row.uid), Number(row.revision))
  const fingerprints: Record<string, string> = {}
  for (const { id, name, role } of data.members) {
    if (role === 'owner') continue
    const items = data.items.filter(
      (item) => item.authorId === id || item.assignedReviewer === id,
    )
    const affected = new Set(items.map((item) => item.id))
    const snapshot: unknown[] = [
      data.code,
      id,
      name,
      role,
      revisions.get(id) ?? 0,
      data.federatedIds?.includes(id),
      data.suspendedReviewerIds?.includes(id),
      data.projects
        .filter((project) => project.memberIds?.includes(id))
        .map((project) => [
          project.id,
          project.revision,
          project.memberRoles?.[id],
          project.authorities?.filter((grant) => grant.uid === id),
        ]),
      items.map((item) => [
        item.id,
        item.authorId,
        item.assignedReviewer,
        item.projectId,
        item.version,
        item.history.length,
        item.state,
        item.confirmed,
        item.granted,
        item.shared,
      ]),
      data.slots.filter(
        (slot) =>
          slot.reviewer === id ||
          slot.secondary === id ||
          affected.has(slot.item),
      ),
      data.pairs?.filter((p) => p.secondary === id || affected.has(p.item)),
      data.slotReplies?.filter((reply) => affected.has(reply.item)),
      data.availability?.find((row) => row.uid === id),
      data.nominations
        .filter((row) => row.uid === id)
        .map((row) => [row.id, row.state]),
    ]
    if (role === 'reviewer') snapshot.push(context)
    fingerprints[id] = createHash('sha256')
      .update(JSON.stringify(snapshot))
      .digest('hex')
  }
  return { memberAccess: fingerprints, ...(impact && { reviewImpact: impact }) }
}
