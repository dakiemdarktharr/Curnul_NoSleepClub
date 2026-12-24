import type { DatabaseSync } from 'node:sqlite'

// Called inside the same transaction as the loss of contributor access.
// A subsequent invitation must not bring back a previous request or receipt.
export function reopenPrivacy(
  db: DatabaseSync,
  author: string,
  project?: string,
) {
  if (
    !db
      .prepare(
        "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='privacy_cases'",
      )
      .get()
  )
    return
  db.prepare(
    `UPDATE privacy_cases SET status='open',revision=revision+1
    WHERE status IN ('assigned','acknowledged') AND item IN (
      SELECT id FROM work_items WHERE author=? AND (? IS NULL OR json_extract(data,'$.projectId')=?)
    )`,
  ).run(author, project ?? null, project ?? null)
}
