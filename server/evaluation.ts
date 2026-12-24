import { createHash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { EvaluationTiming, TrialReport } from '../shared/trials.js'
import type { Label } from '../shared/assessment.js'
import { cases } from './cases.js'
import { lockedLabels } from './assessment.js'
import { automationScores, providerScores } from './evaluationScores.js'

// Pin the template and bot selection, never bearer credentials. Bump this
// revision when changing the prompt, response validation or scoring rubric.
export function evaluationConfig() {
  return createHash('sha256')
    .update(
      JSON.stringify([
        'sop-evaluation-v2',
        process.env.VNPT_SMARTBOT_CONTRACT,
        process.env.VNPT_BOT_ID,
        process.env.VNPT_EVALUATION_VERSION,
      ]),
    )
    .digest('hex')
}

// Include timed provider failures. An expired reservation or a legacy
// result has no observed duration and cannot contribute a zero.
function evaluationTiming(
  db: DatabaseSync,
  revision: string,
): EvaluationTiming[] {
  const rows = db
    .prepare(
      "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='vnpt_timing'",
    )
    .get()
    ? db
        .prepare(
          `
        SELECT case_id, elapsed_ms, decision FROM vnpt_timing
        JOIN vnpt_evaluation USING(revision, case_id)
        WHERE revision=? AND decision<>'pending'`,
        )
        .all(revision)
    : []
  const timed = new Map(rows.map((row) => [String(row.case_id), row]))
  return (['dev', 'evaluation'] as const).map((split) => {
    const group = cases.filter((c) => c.split === split)
    const durations: number[] = []
    let failedMeasured = 0
    for (const c of group) {
      const row = timed.get(c.id)
      if (!row) continue
      const elapsed = Number(row.elapsed_ms)
      if (!Number.isSafeInteger(elapsed) || elapsed < 0)
        throw Error('INVALID_STATE')
      durations.push(elapsed)
      if (row.decision === 'failed') failedMeasured++
    }
    durations.sort((a, b) => a - b)
    const n = durations.length
    return {
      split,
      total: group.length,
      measured: n,
      failedMeasured,
      medianMs: n
        ? (durations[Math.floor((n - 1) / 2)] + durations[Math.floor(n / 2)]) /
          2
        : null,
      p90Ms: n ? durations[Math.ceil(n * 0.9) - 1] : null,
    }
  })
}

// Commit before dispatch. A lost connection consumes the attempt, never a
// second paid request. An expired pending row is scored as a deferral.
export function evaluationReport(
  db: DatabaseSync,
  trial: TrialReport,
  now: number,
) {
  const rows = db
    .prepare(
      "SELECT 1 FROM sqlite_master WHERE type='table' AND name='vnpt_evaluation'",
    )
    .get()
    ? db
        .prepare('SELECT * FROM vnpt_evaluation WHERE revision=?')
        .all(trial.revision)
    : []
  const config = evaluationConfig()
  const changed = rows.some((row) => row.config !== config)
  const labels = new Map<string, Label | null>()
  const seen = new Set<string>()
  let failed = 0,
    pending = false
  for (const row of rows) {
    const id = String(row.case_id)
    if (
      !cases.some((c) => c.id === id) ||
      seen.has(id) ||
      typeof row.started !== 'number' ||
      !Number.isSafeInteger(row.started) ||
      row.started < 0 ||
      (row.decision === 'pending' || row.decision === 'failed'
        ? row.clause !== null
        : typeof row.clause !== 'number' ||
          ![1, 2, 3].includes(row.clause) ||
          !['changed', 'same', 'uncertain'].includes(String(row.decision)))
    )
      throw Error('INVALID_STATE')
    seen.add(id)
    if (row.decision === 'pending' && Number(row.started) + 60000 > now) {
      pending = true
      continue
    }
    if (row.decision === 'pending' || row.decision === 'failed') {
      failed++
      labels.set(id, null)
    } else
      labels.set(id, {
        decision: row.decision as Label['decision'],
        clause: Number(row.clause),
      })
  }
  const complete =
    !changed &&
    !trial.stopped &&
    trial.completed === trial.total &&
    trial.scores.length > 0 &&
    labels.size === cases.length
  const gold = complete ? lockedLabels(db) : null
  if (complete && !gold) throw Error('INVALID_STATE')
  const automation = gold ? automationScores(gold, labels) : undefined
  const evaluation = {
    ...(changed ? { configChanged: true } : {}),
    attempted: rows.length,
    total: cases.length,
    failed,
    pending,
    scores: automation ? providerScores(automation) : [],
    ...(complete && { timing: evaluationTiming(db, trial.revision) }),
  }
  return { evaluation, ...(automation && { automation }) }
}

export function evaluation(db: DatabaseSync, trial: TrialReport, now: number) {
  return evaluationReport(db, trial, now).evaluation
}

export function reserveEvaluation(
  db: DatabaseSync,
  trial: TrialReport,
  input: Record<string, unknown>,
  now: number,
) {
  if (
    Object.keys(input).some(
      (k) =>
        ![
          'action',
          'actorId',
          'sessionTag',
          'trialRevision',
          'expected',
        ].includes(k),
    )
  )
    throw Error('INVALID_INPUT')
  const current = evaluation(db, trial, now)
  if (current.configChanged) throw Error('NOT_CONFIGURED')
  if (
    input.trialRevision !== trial.revision ||
    input.expected !== current.attempted ||
    current.attempted >= cases.length
  )
    throw Error('CONFLICT')
  if (
    current.pending ||
    db
      .prepare("SELECT 1 FROM auth_log WHERE action='analyze' AND at>?")
      .get(new Date(now - 60000).toISOString())
  )
    throw Error('RATE_LIMITED')
  db.exec(`CREATE TABLE IF NOT EXISTS vnpt_evaluation (
    revision TEXT NOT NULL, case_id TEXT NOT NULL, started INTEGER NOT NULL,
    decision TEXT NOT NULL CHECK(decision IN ('pending','failed','changed','same','uncertain')),
    clause INTEGER, config TEXT NOT NULL, PRIMARY KEY(revision,case_id)
  ) STRICT`)
  const id = cases[current.attempted].id
  const config = evaluationConfig()
  db.prepare("INSERT INTO vnpt_evaluation VALUES (?,?,?,'pending',NULL,?)").run(
    trial.revision,
    id,
    now,
    config,
  )
  return { id, started: now, revision: trial.revision, config }
}

export function finishEvaluation(
  db: DatabaseSync,
  ticket: ReturnType<typeof reserveEvaluation>,
  label: Label | null,
  now: number,
  elapsedMs: number,
) {
  if (ticket.config !== evaluationConfig()) throw Error('NOT_CONFIGURED')
  if (!Number.isSafeInteger(elapsedMs) || elapsedMs < 0)
    throw Error('INVALID_STATE')
  if (now < ticket.started || now >= ticket.started + 60000)
    throw Error('CONFLICT')
  const changed = db
    .prepare(
      "UPDATE vnpt_evaluation SET decision=?,clause=? WHERE revision=? AND case_id=? AND started=? AND decision='pending'",
    )
    .run(
      label?.decision ?? 'failed',
      label?.clause ?? null,
      ticket.revision,
      ticket.id,
      ticket.started,
    )
  if (!changed.changes) throw Error('CONFLICT')
  db.exec(`CREATE TABLE IF NOT EXISTS vnpt_timing (
    revision TEXT NOT NULL, case_id TEXT NOT NULL,
    elapsed_ms INTEGER NOT NULL CHECK(elapsed_ms>=0),
    PRIMARY KEY(revision,case_id)
  ) STRICT`)
  db.prepare(
    'INSERT INTO vnpt_timing(revision,case_id,elapsed_ms) VALUES(?,?,?)',
  ).run(ticket.revision, ticket.id, elapsedMs)
}
