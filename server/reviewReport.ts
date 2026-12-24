import type { DatabaseSync } from 'node:sqlite'
import type { ReviewReport, Timing } from '../shared/reviewReport.js'
import type { Actor, WorkRole } from '../shared/work.js'

const roles: WorkRole[] = ['detect', 'write', 'test', 'approve']
const totals = () => ({
  opened: 0,
  pending: 0,
  interrupted: 0,
  completed: 0,
  times: [] as number[],
})
type Totals = ReturnType<typeof totals>
type Episode = {
  kind: 'appeals' | 'corrections'
  version: number
  since: number | null
  totals?: Totals
}
type RecordState = {
  version: number
  linked: boolean
  state: string
  appealing: boolean
  roleVersion?: number
  role?: WorkRole
  open?: Episode
}

function summarize({ times, ...counts }: Totals): Timing {
  times.sort((a, b) => a - b)
  const n = times.length
  return {
    ...counts,
    measured: n,
    medianMs: n
      ? (times[Math.floor((n - 1) / 2)] + times[Math.floor(n / 2)]) / 2
      : null,
    p90Ms: n ? times[Math.ceil(0.9 * n) - 1] : null,
  }
}

function timestamp(value: unknown): number | null {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(
      value,
    )
  )
    return null
  const at = Date.parse(value)
  const day = value.slice(0, 10)
  if (!Number.isFinite(at) || new Date(day).toISOString().slice(0, 10) !== day)
    return null
  return at
}

function finish(item: RecordState, completed: boolean, at: number | null) {
  const open = item.open
  delete item.open
  if (!open?.totals) return
  if (!completed) {
    open.totals.interrupted++
    return
  }
  open.totals.completed++
  if (open.since !== null && at !== null && at >= open.since)
    open.totals.times.push(at - open.since)
}

export function reviewReport(db: DatabaseSync, actor: Actor): ReviewReport {
  if (
    actor.role !== 'owner' ||
    !db
      .prepare(
        "SELECT 1 FROM accounts WHERE id=? AND enabled=1 AND role='owner'",
      )
      .get(actor.id)
  )
    throw Error('FORBIDDEN')
  const groups = new Map(
    roles.map((role) => [role, { appeals: totals(), corrections: totals() }]),
  )
  const items = new Map<string, RecordState>()
  const waiting: ReviewReport['waiting'] = []
  let unknownRole = 0
  // Linked status is immutable. Current state is used only to reconcile
  // outstanding work, never to attribute completed episodes to a role.
  for (const row of db
    .prepare(
      `
    SELECT id,json_extract(data,'$.version') AS version,json_extract(data,'$.state') AS state,
      json_extract(data,'$.linked') AS linked,json_type(data,'$.appeal') AS appeal
    FROM work_items`,
    )
    .iterate()) {
    items.set(String(row.id), {
      version: Number(row.version),
      state: String(row.state),
      linked: row.linked === 1,
      appealing: row.appeal === 'object',
    })
  }
  const events = db
    .prepare(
      `
    SELECT item,json_extract(event,'$.action') AS action,json_extract(event,'$.version') AS version,
      json_extract(event,'$.at') AS at,
      CASE WHEN json_valid(revision) THEN json_extract(revision,'$.role') END AS role,
      CASE WHEN json_valid(revision) THEN json_extract(revision,'$.version') END AS snapshot_version
    FROM work_history
    WHERE json_extract(event,'$.action') IN ('create','revise','dependencyReopen','appeal','verify','decline','changes','expireEvidence','restore')
    ORDER BY seq`,
    )
    .iterate()
  for (const e of events) {
    const item = items.get(String(e.item))
    if (!item) continue
    const version = Number(e.version)
    const at = timestamp(e.at)
    if (e.action === 'dependencyReopen') {
      // A new review version inherits the same evidence and contribution role.
      finish(item, false, at)
      if (item.roleVersion === version - 1) item.roleVersion = version
      continue
    }
    if (e.action === 'create' || e.action === 'revise') {
      const completed =
        e.action === 'revise' &&
        !item.linked &&
        item.open?.kind === 'corrections' &&
        version === item.open.version + 1
      finish(item, completed, at)
      item.roleVersion = version
      item.role =
        (e.snapshot_version === null || e.snapshot_version === version) &&
        roles.includes(e.role as WorkRole)
          ? (e.role as WorkRole)
          : undefined
      continue
    }
    if (e.action === 'expireEvidence' || e.action === 'restore') {
      finish(item, false, at)
      continue
    }
    if (
      item.open?.kind === 'appeals' &&
      item.open.version === version &&
      (e.action === 'changes' ||
        e.action === 'verify' ||
        e.action === 'decline')
    )
      finish(item, true, at)
    // A changes decision can both close an appeal and open a correction.
    if (e.action !== 'appeal' && (e.action !== 'changes' || item.linked))
      continue
    finish(item, false, at)
    const kind = e.action === 'appeal' ? 'appeals' : 'corrections'
    const group =
      item.roleVersion === version && item.role
        ? groups.get(item.role)
        : undefined
    if (group) group[kind].opened++
    else unknownRole++
    item.open = { kind, version, since: at, totals: group?.[kind] }
  }
  for (const [id, item] of items) {
    const appeal = item.state === 'pending' && item.appealing
    const episode = item.open
    const current = episode?.version === item.version
    if (appeal) {
      const since = current && episode.kind === 'appeals' ? episode.since : null
      waiting.push({
        id,
        since: since === null ? null : new Date(since).toISOString(),
      })
    }
    if (!episode?.totals) continue
    if (
      current &&
      (episode.kind === 'appeals' ? appeal : item.state === 'changes')
    )
      episode.totals.pending++
    else episode.totals.interrupted++
  }
  waiting.sort(
    (a, b) =>
      Number(a.since === null) - Number(b.since === null) ||
      (a.since ?? '').localeCompare(b.since ?? '') ||
      a.id.localeCompare(b.id),
  )
  return {
    byRole: Array.from(groups, ([role, group]) => ({
      role,
      appeals: summarize(group.appeals),
      corrections: summarize(group.corrections),
    })),
    unknownRole,
    waiting,
  }
}
