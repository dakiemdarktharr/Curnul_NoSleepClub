import type { DatabaseSync } from 'node:sqlite'

function initialized(db: DatabaseSync) {
  return !!db
    .prepare(
      "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='review_pair_declines'",
    )
    .get()
}

// The refusal follows that person across role changes on this version,
// without preventing a replacement reviewer from using the same time.
export function pairDeclined(
  db: DatabaseSync,
  item: string,
  version: number,
  reviewer: string,
  start: number,
) {
  return (
    initialized(db) &&
    !!db
      .prepare(
        `SELECT 1 FROM review_pair_declines
    WHERE item=? AND version=? AND reviewer=? AND start=?`,
      )
      .get(item, version, reviewer, start)
  )
}

// Only publicRows can be attached to the owner response. The private index
// also keeps multiple refusals at the same time separate for scheduling.
export function pairDeclineIndex(db: DatabaseSync, now: number) {
  const publicRows: { item: string; start: number }[] = []
  const excluded = new Set<string>()
  if (initialized(db)) {
    for (const row of db
      .prepare(
        `SELECT d.item,d.reviewer,d.start FROM review_pair_declines d
      JOIN work_items w ON w.id=d.item AND json_extract(w.data,'$.version')=d.version
      WHERE d.start>? AND json_extract(w.data,'$.state')='pending'
      ORDER BY d.start,d.item,d.reviewer`,
      )
      .iterate(now)) {
      const item = String(row.item)
      const start = Number(row.start)
      const last = publicRows.at(-1)
      if (last?.item !== item || last.start !== start)
        publicRows.push({ item, start })
      excluded.add(item + '/' + row.reviewer + '/' + start)
    }
  }
  return { publicRows, excluded }
}
