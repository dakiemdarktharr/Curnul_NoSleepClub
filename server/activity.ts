import { assignedAuthority } from './authority.js'
import { effectiveScopes } from './projectPolicy.js'
import type { DatabaseSync } from 'node:sqlite'
import type { Actor, WorkAction, WorkRole } from '../shared/work.js'

export type ActivityEvent = {
  day: string
  at: string
  itemId: string
  outcome: string
  action: WorkAction
  performed: boolean
  role: WorkRole
  title: string
  verified: boolean
}

const businessDay = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Ho_Chi_Minh',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

export function activity(db: DatabaseSync, actor: Actor): ActivityEvent[] {
  if (!['member', 'reviewer', 'owner'].includes(actor.role)) return []
  if (
    !db
      .prepare('SELECT 1 FROM accounts WHERE id=? AND role=? AND enabled=1')
      .get(actor.id, actor.role)
  )
    return []

  // Older workspaces need no migration just to read manual activity.
  const linked = db
    .prepare(
      "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='nominations'",
    )
    .get()
  const join = linked ? 'LEFT JOIN nominations n ON n.item_id = w.id' : ''
  const pair = linked ? 'n.ticket,n.sop' : 'NULL AS ticket,NULL AS sop'

  // Snapshot access is checked before projecting an event. A former reviewer
  // loses access to actions on other authors' items, including past decisions.
  const allowed = effectiveScopes(db, actor)
  const rows = db
    .prepare(
      `
    SELECT h.item,h.actor,w.author,w.source,w.contribution_role,json_extract(w.data,'$.projectId') AS project,
      json_extract(w.data,'$.title') AS title,
      json_extract(h.event,'$.at') AS at,
      json_extract(h.event,'$.action') AS action,
      (json_extract(w.data,'$.state')='verified'
       AND json_extract(w.data,'$.confirmed')=1
       AND json_extract(w.data,'$.granted')=1
       AND json_extract(w.data,'$.version')=json_extract(h.event,'$.version')) AS credit,
      ${pair}
    FROM work_history h JOIN work_items w ON w.id=h.item
    ${join}
    WHERE (w.author=? OR (h.actor=? AND (?='owner' OR
        (coalesce(json_extract(w.data,'$.projectId'),'') IN (SELECT value FROM json_each(?)) AND ${assignedAuthority(db)} AND json_extract(w.data,'$.assignedReviewer')=?))))
      AND coalesce(json_extract(w.data,'$.projectId'),'') IN (SELECT value FROM json_each(?))
      AND json_extract(h.event, '$.action') NOT IN ('export','pilotLock','assignReviewer','setAmount','setDependency','dependencyReopen','dependencyRelease','restore','projectAccess','workspaceAccess')
    ORDER BY at DESC,h.seq DESC
  `,
    )
    .iterate(
      actor.id,
      actor.id,
      actor.role,
      allowed.review,
      actor.id,
      allowed.contribute,
    )

  const tokens = new Map<string, string>()
  const events: ActivityEvent[] = []
  for (const row of rows) {
    // These grouping keys never leave the server. Token values are local to this response.
    const key =
      row.ticket === null
        ? JSON.stringify(['manual', row.project, row.source])
        : JSON.stringify(['linked', row.project, row.ticket, row.sop])
    const outcome = tokens.get(key) ?? 'o' + (tokens.size + 1)
    tokens.set(key, outcome)
    const at = String(row.at)
    events.push({
      day: businessDay.format(new Date(at)),
      at,
      itemId: String(row.item),
      outcome,
      action: row.action as WorkAction,
      performed: row.actor === actor.id,
      role: row.contribution_role as WorkRole,
      title: String(row.title),
      verified: row.author === actor.id && row.credit === 1,
    })
  }
  return events
}
