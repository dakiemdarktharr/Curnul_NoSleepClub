import type { DatabaseSync } from 'node:sqlite'
import type { FeedRow, ImportStats } from '../shared/import.js'

type Summary = Record<FeedRow['source'], ImportStats>

function version(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 9999
  )
}

// Reconcile against the original audit counts, never against the live inbox.
// Subsequent manual imports can legitimately change any stored version.
function valid(
  value: unknown,
  release: number,
  summary: Summary,
): value is FeedRow[] {
  if (!Array.isArray(value) || value.length > 48) return false
  const seen = new Set<string>()
  let offset = 0
  for (const source of ['ticket', 'sop'] as const) {
    const remaining = { ...summary[source] }
    const size = Object.values(remaining).reduce((n, count) => n + count, 0)
    if (release === 4 ? size !== 24 : size < 1 || size > 20) return false
    const pattern =
      source === 'ticket' ? /^DEMO-T-[0-9]{3}$/ : /^DEMO-S-[0-9]{3}$/
    for (let i = 0; i < size; i++) {
      const row = value[offset++] as FeedRow
      if (!row || row.source !== source || Object.keys(row).length !== 7)
        return false
      const {
        id,
        version: incoming,
        withdrawn,
        outcome,
        storedVersion,
        storedWithdrawn,
      } = row
      if (
        typeof id !== 'string' ||
        !pattern.test(id) ||
        seen.has(id) ||
        !version(incoming) ||
        !version(storedVersion) ||
        typeof withdrawn !== 'boolean' ||
        typeof storedWithdrawn !== 'boolean' ||
        typeof outcome !== 'string' ||
        !Object.hasOwn(remaining, outcome) ||
        remaining[outcome] < 1 ||
        (outcome === 'updated' && incoming === 1) ||
        (outcome === 'older'
          ? storedVersion <= incoming
          : storedVersion !== incoming || storedWithdrawn !== withdrawn)
      )
        return false
      remaining[outcome]--
      seen.add(id)
    }
  }
  return offset === value.length
}

export function saveFeedReceipt(
  db: DatabaseSync,
  logId: number,
  release: number,
  summary: Summary,
  rows: FeedRow[],
) {
  if (
    !Number.isSafeInteger(logId) ||
    logId <= 0 ||
    !valid(rows, release, summary)
  )
    throw Error('INVALID_STATE')
  db.exec(`CREATE TABLE IF NOT EXISTS feed_receipt(
    log_id INTEGER PRIMARY KEY, release INTEGER NOT NULL, rows TEXT NOT NULL);
    DELETE FROM feed_receipt`)
  const result = db
    .prepare('INSERT INTO feed_receipt(log_id,release,rows) VALUES(?,?,?)')
    .run(logId, release, JSON.stringify(rows))
  if (result.changes !== 1) throw Error('INVALID_STATE')
}

export function readFeedReceipt(
  db: DatabaseSync,
  logId: number,
  release: number,
  summary: Summary,
) {
  try {
    const [receipt, extra] = db
      .prepare(
        `SELECT log_id,release,
      CASE WHEN length(CAST(rows AS BLOB)) <= 12288 THEN rows END AS rows
      FROM feed_receipt LIMIT 2`,
      )
      .all()
    if (
      !receipt ||
      extra ||
      receipt.log_id !== logId ||
      receipt.release !== release ||
      !Number.isSafeInteger(logId) ||
      logId <= 0 ||
      typeof receipt.rows !== 'string'
    )
      return
    const rows: unknown = JSON.parse(receipt.rows)
    // Reject noncanonical encodings such as duplicate JSON keys.
    if (valid(rows, release, summary) && JSON.stringify(rows) === receipt.rows)
      return rows
  } catch {
    // Older databases have no receipt. Always preserve the independent summary.
    return
  }
}
