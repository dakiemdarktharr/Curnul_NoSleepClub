import type { DatabaseSync } from 'node:sqlite'
import type { Item } from '../shared/work.js'

// Share one eligibility predicate between authorized read models and writes.
// Bind the nomination, pairing, recipient and project, never just the title.
function candidates(db: DatabaseSync) {
  if (
    !db
      .prepare(
        "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='nominations'",
      )
      .get()
  )
    return
  const scoped = db
    .prepare(
      "SELECT 1 FROM pragma_table_info('nominations') WHERE name='project_id'",
    )
    .get()
  const candidate = db.prepare(
    `
    SELECT n.id FROM nominations n
    JOIN intake_links l ON l.link_id=n.link_id AND l.ticket=n.ticket AND l.sop=n.sop
    JOIN intake_events t ON t.source='ticket' AND t.id=l.ticket AND t.title<>''
    JOIN intake_events s ON s.source='sop' AND s.id=l.sop AND s.title<>''
    WHERE n.item_id=? AND n.uid=? AND n.role=? AND n.title=? AND n.state='cancelled'
      ${scoped ? 'AND n.project_id=?' : ''}
      AND NOT EXISTS (
        SELECT 1 FROM nominations other
        WHERE other.uid=n.uid AND other.role=n.role AND other.link_id=n.link_id
        AND (other.rowid>n.rowid OR other.state IN ('offered','inquiry','accepted'))
      )
  `,
  )
  return (item: Omit<Item, 'history'>) => {
    if (!item.linked || (!scoped && item.projectId)) return
    const rows = candidate.all(
      item.id,
      item.authorId,
      item.role,
      item.title,
      ...(scoped ? [item.projectId ?? ''] : []),
    )
    return rows.length === 1 ? rows[0].id : undefined
  }
}

// Only mutate the authorized response copy. Planner needs the prior actor ID,
// other accounts need only the reason and their own eligibility.
export function projectAppeals(
  db: DatabaseSync,
  actor: { id: string; role: string },
  items: Item[],
) {
  let lookup: ReturnType<typeof candidates>
  for (const item of items) {
    if (actor.role !== 'owner') {
      if (item.appeal && item.appeal.priorReviewerId !== actor.id)
        delete item.appeal.priorReviewerId
      if (item.appealExcluded !== actor.id) delete item.appealExcluded
    }
    if (
      item.authorId === actor.id &&
      item.linked &&
      (item.state === 'declined' || item.state === 'changes') &&
      !item.history.some(
        (e) => e.action === 'appeal' && e.version === item.version,
      )
    ) {
      lookup ??= candidates(db)
      item.appealSourceCurrent = !!lookup?.(item)
    }
  }
}

// Runs inside the work event transaction, after author and version checks.
export function reopenNomination(
  db: DatabaseSync,
  item: Omit<Item, 'history'>,
) {
  const id = item.appeal && candidates(db)?.(item)
  if (!id) throw Error('APPEAL_SOURCE')
  db.prepare("UPDATE nominations SET state='accepted' WHERE id=?").run(id)
}
