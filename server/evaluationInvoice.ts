import type { DatabaseSync } from 'node:sqlite'
import type { TrialReport } from '../shared/trials.js'

type Invoice = NonNullable<TrialReport['evaluation']>['invoice']

function latest(db: DatabaseSync, trial: string): Invoice {
  if (
    !db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='vnpt_invoices'",
      )
      .get()
  )
    return
  const row = db
    .prepare(
      'SELECT revision,total_vnd,billed,at FROM vnpt_invoices WHERE trial=? ORDER BY revision DESC LIMIT 1',
    )
    .get(trial)
  if (row)
    return {
      revision: Number(row.revision),
      totalVnd: Number(row.total_vnd),
      billed: Number(row.billed),
      at: Number(row.at),
    }
}

const fields = new Set([
  'action',
  'actorId',
  'sessionTag',
  'trialRevision',
  'revision',
  'billed',
  'totalVnd',
])
function whole(x: unknown, limit: number): x is number {
  return (
    typeof x === 'number' && Number.isSafeInteger(x) && x >= 0 && x <= limit
  )
}

// Called only from the owner's authorized evaluation view. The same provider
// response powers both arms, so there is one statement per cohort.
export function attachInvoice(
  db: DatabaseSync,
  trial: TrialReport,
  input: Record<string, unknown>,
  now: number,
) {
  const save = input.action === 'saveEvaluationInvoice'
  const ev = trial.evaluation
  if (!ev || !ev.scores.length || trial.stopped || ev.configChanged) {
    if (save)
      throw Error(ev?.configChanged ? 'NOT_CONFIGURED' : 'INVALID_STATE')
    return false
  }
  const current = latest(db, trial.revision)
  if (current) ev.invoice = current
  if (!save) return false
  if (input.trialRevision !== trial.revision) throw Error('CONFLICT')
  const { revision, billed, totalVnd } = input
  if (
    Object.keys(input).some((k) => !fields.has(k)) ||
    !whole(revision, Number.MAX_SAFE_INTEGER - 1) ||
    !whole(billed, ev.total) ||
    !whole(totalVnd, 1e12) ||
    (!billed && totalVnd)
  )
    throw Error('INVALID_INPUT')
  if (
    current &&
    revision + 1 === current.revision &&
    billed === current.billed &&
    totalVnd === current.totalVnd
  )
    return false
  if (revision !== (current?.revision ?? 0)) throw Error('STALE_VERSION')
  if (current && billed === current.billed && totalVnd === current.totalVnd)
    return false
  db.exec(`CREATE TABLE IF NOT EXISTS vnpt_invoices (
    trial TEXT NOT NULL, revision INTEGER NOT NULL, total_vnd INTEGER NOT NULL,
    billed INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(trial,revision)
  ) STRICT`)
  db.prepare('INSERT INTO vnpt_invoices VALUES(?,?,?,?,?)').run(
    trial.revision,
    revision + 1,
    totalVnd,
    billed,
    now,
  )
  db.prepare('DELETE FROM vnpt_invoices WHERE trial=? AND revision<=?').run(
    trial.revision,
    revision + 1 - 12,
  )
  ev.invoice = { revision: revision + 1, billed, totalVnd, at: now }
  return true
}
