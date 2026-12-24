import { createHmac } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { WorkspaceData } from '../shared/session.js'
import { assignReviewer } from './scope.js'
import { reserve, reservations } from './reservations.js'
import { reservePair } from './pairedReview.js'
import { fresh, slotMs } from '../shared/availability.js'

// A read-only preview is bound to this session and both exact alternatives.
// Never accept browser-provided reviewer identities or times on apply.
export function planPreview(
  db: DatabaseSync,
  data: WorkspaceData,
  sid: string,
) {
  const controlled = data.projects.filter((p) => p.controlled)
  const ids = new Set(controlled.map((p) => p.id))
  return createHmac('sha256', sid)
    .update(
      JSON.stringify([
        'sop-plan-v1',
        // A reserve followed by a release can restore all visible fields.
        // Bind the last booking event too, so that old previews stay retired.
        db
          .prepare(
            "SELECT max(rowid) AS n FROM auth_log WHERE action IN ('reserve','release','applySop','planReviews','replySlot','cosign','declinePair')",
          )
          .get()?.n,
        data.code,
        data.actor.id,
        data.sopPlan,
        controlled,
        data.items
          .filter(
            (i) => i.projectId && ids.has(i.projectId) && i.state === 'pending',
          )
          .map((i) => [
            i.id,
            i.version,
            i.history.length,
            i.amount,
            i.assignedReviewer,
          ]),
        data.members,
        data.suspendedReviewerIds,
        data.availability,
        data.slots,
        data.slotReplies,
        data.declinedSlots,
        data.pairs,
        data.pairDeclines,
        data.dependencies,
      ]),
    )
    .digest('hex')
}

// Runs under the service booking savepoint, with a freshly computed owner projection.
export function applySchedule(
  db: DatabaseSync,
  data: WorkspaceData,
  scenario: 'before' | 'after',
  preview: string,
) {
  const { sopPlan, actor } = data
  if (actor.role !== 'owner') throw Error('FORBIDDEN')
  if (!sopPlan || sopPlan.preview !== preview) throw Error('STALE_VERSION')
  const existing = new Map(data.slots.map((s) => [s.item, s]))
  const items = new Map(data.items.map((i) => [i.id, i]))
  const declared = new Map(data.availability?.map((d) => [d.uid, d]))
  const edits = []
  for (const { id, start, reviewers } of sopPlan[scenario].assignments) {
    const item = items.get(id)
    const [reviewer, secondary] = reviewers
    const held = existing.get(id)
    if (
      !item ||
      !reviewer ||
      (held &&
        (held.start !== start ||
          held.reviewer !== reviewer ||
          (held.secondary && held.secondary !== secondary)))
    )
      throw Error('STALE_VERSION')
    if (held && held.secondary === secondary) continue
    let revision = item.history.length
    const entry = { id, start, reviewer, version: item.version }
    if (!item.assignedReviewer) {
      assignReviewer(db, actor, { ...entry, revision })
      revision++
    }
    reserve(db, actor, { ...entry, action: 'reserve', revision }, !!secondary)
    if (secondary) {
      const booking =
        held?.booking ??
        String(
          db.prepare('SELECT booking FROM review_slots WHERE item=?').get(id)
            ?.booking ?? '',
        )
      if (!booking) throw Error('CONFLICT')
      reservePair(db, actor, { id, reviewer: secondary, start, booking })
    }
    edits.push({ id, start, reviewer, secondary })
  }
  if (!edits.length) throw Error('INVALID_STATE')
  const saved = new Map(reservations(db, actor).map((s) => [s.item, s]))
  const now = Date.now()
  for (const { id, start, reviewers } of sopPlan[scenario].assignments) {
    const slot = saved.get(id)
    if (
      !slot ||
      slot.start !== start ||
      slot.reviewer !== reviewers[0] ||
      slot.secondary !== reviewers[1] ||
      start <= now ||
      start % slotMs !== 0
    )
      throw Error('STALE_VERSION')
    for (const uid of reviewers) {
      const d = declared.get(uid)
      if (
        !d ||
        d.manual ||
        !fresh(d.checkedAt, now) ||
        !d.starts.includes(start)
      )
        throw Error('STALE_VERSION')
    }
  }
  return edits
}
