import { createHash, randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { Actor } from '../shared/work.js'
import type { Label } from '../shared/assessment.js'
import type { TrialMethod, TrialTask, TrialReport } from '../shared/trials.js'
import { lockedLabels } from './assessment.js'
import { cases, caseRevision } from './cases.js'
import { predict } from './scoring.js'
import { trialScores } from './trialMetrics.js'

const arms: TrialMethod[] = ['manual', 'text', 'rules']
const revision = createHash('sha256')
  .update(
    JSON.stringify([
      'timed-trials-v1',
      caseRevision,
      arms,
      cases.map((c) => [predict('text', c), predict('rules', c)]),
    ]),
  )
  .digest('hex')
const total = cases.length * arms.length
const reclaimAfter = 24 * 60 * 60 * 1000

type Claim = {
  case_id: string
  arm: TrialMethod
  actor: string
  token: string
  stage: 'primary' | 'handoff'
  state: 'active' | 'abandoned' | 'deferred' | 'closed'
  started: number
  claimed: number
  submitted: number | null
  decision: Label['decision'] | null
  clause: number | null
}
type Slot = Pick<Claim, 'case_id' | 'arm'> & { previous?: Claim }

function exists(db: DatabaseSync, table: string) {
  return !!db
    .prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?")
    .get(table)
}
function init(db: DatabaseSync) {
  db.exec(`
 CREATE TABLE IF NOT EXISTS trial_claims(
 revision TEXT NOT NULL, case_id TEXT NOT NULL, arm TEXT NOT NULL CHECK(arm IN ('manual','text','rules')),
 actor TEXT NOT NULL REFERENCES accounts(id), token TEXT PRIMARY KEY,
 stage TEXT NOT NULL CHECK(stage IN ('primary','handoff')),
 state TEXT NOT NULL CHECK(state IN ('active','abandoned','deferred','closed')),
 started INTEGER NOT NULL, claimed INTEGER NOT NULL, submitted INTEGER,
 decision TEXT, clause INTEGER, UNIQUE(revision,case_id,actor)
 ) STRICT;
 CREATE UNIQUE INDEX IF NOT EXISTS trial_single_task ON trial_claims(revision,actor) WHERE state='active';
 CREATE UNIQUE INDEX IF NOT EXISTS trial_single_result ON trial_claims(revision,case_id,arm) WHERE state IN ('active','closed');
 `)
}

// Membership changes and reassignment leave exposure history intact.
export function invalidateTrialClaims(db: DatabaseSync, uid: string) {
  if (exists(db, 'trial_claims'))
    db.prepare(
      "UPDATE trial_claims SET state='abandoned' WHERE actor=? AND state='active'",
    ).run(uid)
}

function readClaims(db: DatabaseSync) {
  return exists(db, 'trial_claims')
    ? (db
        .prepare('SELECT * FROM trial_claims WHERE revision=? ORDER BY rowid')
        .all(revision) as Claim[])
    : []
}

function exposures(db: DatabaseSync, uid: string) {
  const seen = new Set<string>()
  for (const table of ['assessment_votes', 'assessment_vote_archive']) {
    if (!exists(db, table)) continue
    for (const r of db
      .prepare(`SELECT case_id FROM ${table} WHERE actor=? AND revision=?`)
      .all(uid, caseRevision))
      seen.add(String(r.case_id))
  }
  if (exists(db, 'trial_claims'))
    for (const r of db
      .prepare('SELECT case_id FROM trial_claims WHERE actor=?')
      .all(uid))
      seen.add(String(r.case_id))
  return seen
}

function options(db: DatabaseSync, uid: string, rows: Claim[], now: number) {
  const active = rows.find((r) => r.actor === uid && r.state === 'active')
  const seen = exposures(db, uid)
  const latest = new Map<string, Claim>()
  const counts = { manual: 0, text: 0, rules: 0 }
  // An active claim may be resumed. Any terminal transition invalidates
  // delayed start/take requests without breaking exact submission retries.
  let sequence = 0
  for (const r of rows) {
    latest.set(r.case_id + ':' + r.arm, r)
    if (r.actor === uid && r.state !== 'active') sequence++
    if (r.actor === uid && r.stage === 'primary') counts[r.arm]++
  }
  const slots = [...latest.values()]
  let primary: Slot | undefined, handoff: Slot | undefined
  if (!active) {
    // A takeover is explicit. An old claim remains valid until another
    // eligible person actually takes it, even after the 24h threshold.
    for (const r of slots.sort((a, b) => a.started - b.started)) {
      if (
        seen.has(r.case_id) ||
        r.state === 'closed' ||
        (r.state === 'active' && now - r.claimed < reclaimAfter)
      )
        continue
      const slot = { case_id: r.case_id, arm: r.arm, previous: r }
      if (r.stage === 'handoff' || r.state === 'deferred') handoff ??= slot
      else primary ??= slot
    }
    // Rotate the preferred arm by case. Break ties in favor of arms this
    // reviewer has used less, without letting them pick a case or method.
    for (let i = 0; !primary && i < cases.length; i++) {
      const id = cases[i].id
      if (seen.has(id)) continue
      const available = arms
        .map((_, j) => arms[(i + j) % arms.length])
        .filter((arm) => !latest.has(id + ':' + arm))
      const arm = available.sort((a, b) => counts[a] - counts[b])[0]
      if (arm) primary = { case_id: id, arm }
    }
  }
  return { active, primary, handoff, slots, sequence }
}

function claim(
  db: DatabaseSync,
  uid: string,
  slot: Slot,
  handoff: boolean,
  now: number,
) {
  init(db)
  const prev = slot.previous
  if (prev && now < (prev.submitted ?? prev.claimed)) throw Error('CONFLICT')
  if (prev?.state === 'active') {
    const changed = db
      .prepare(
        "UPDATE trial_claims SET state='abandoned' WHERE token=? AND state='active'",
      )
      .run(prev.token)
    if (!changed.changes) throw Error('CONFLICT')
  }
  const inserted = db
    .prepare(
      `INSERT INTO trial_claims
 (revision,case_id,arm,actor,token,stage,state,started,claimed)
 VALUES(?,?,?,?,?,?,'active',?,?) ON CONFLICT DO NOTHING`,
    )
    .run(
      revision,
      slot.case_id,
      slot.arm,
      uid,
      randomUUID(),
      handoff ? 'handoff' : 'primary',
      prev?.started ?? now,
      now,
    )
  if (!inserted.changes) throw Error('CONFLICT')
}

function submit(
  db: DatabaseSync,
  uid: string,
  rows: Claim[],
  input: Record<string, unknown>,
  now: number,
) {
  const { token, decision, clause, defer } = input
  const row = rows.find((r) => r.actor === uid && r.token === token)
  if (!row || row.state === 'abandoned') throw Error('CONFLICT')
  let result: Label | null = null
  if (defer === true) {
    if (decision !== undefined || clause !== undefined)
      throw Error('INVALID_INPUT')
    if (row.stage === 'handoff') throw Error('INVALID_STATE')
  } else {
    if (
      (defer !== undefined && defer !== false) ||
      (decision !== 'changed' &&
        decision !== 'same' &&
        decision !== 'uncertain') ||
      typeof clause !== 'number' ||
      !Number.isInteger(clause) ||
      clause < 1 ||
      clause > 3
    )
      throw Error('INVALID_INPUT')
    result = { decision, clause }
  }
  const state = result ? 'closed' : 'deferred'
  const answer = result?.decision ?? null,
    citation = result?.clause ?? null
  if (row.state !== 'active') {
    if (
      row.state === state &&
      row.decision === answer &&
      row.clause === citation
    )
      return
    throw Error('CONFLICT')
  }
  if (now < row.claimed) throw Error('CONFLICT')
  const update = db
    .prepare(
      `UPDATE trial_claims SET state=?,submitted=?,decision=?,clause=?
 WHERE token=? AND actor=? AND state='active'`,
    )
    .run(state, now, answer, citation, row.token, uid)
  if (!update.changes) throw Error('CONFLICT')
}

function task(r: Claim): TrialTask {
  const { id, before, after, amount } = cases.find((c) => c.id === r.case_id)!
  return {
    id,
    before,
    after,
    amount,
    method: r.arm,
    token: r.token,
    startedAt: r.started,
    handoff: r.stage === 'handoff',
    ...(r.arm === 'manual'
      ? {}
      : { hint: predict(r.arm, { before, after, amount }) }),
  }
}

function execute(
  db: DatabaseSync,
  actor: Actor,
  input: Record<string, unknown>,
): TrialReport {
  if (
    (actor.role !== 'owner' && actor.role !== 'reviewer') ||
    !db
      .prepare('SELECT 1 FROM accounts WHERE id=? AND role=? AND enabled=1')
      .get(actor.id, actor.role)
  )
    throw Error('FORBIDDEN')
  const labels = lockedLabels(db)
  if (
    !labels ||
    cases.length !== 30 ||
    labels.size !== cases.length ||
    cases.some((c) => !labels.has(c.id))
  )
    throw Error('INVALID_STATE')
  const now = Date.now()
  const { action } = input
  const uid = actor.id
  if (action !== 'trialState') {
    if (input.trialRevision !== revision) throw Error('CONFLICT')
    const rows = readClaims(db)
    if (action === 'submitTrial') submit(db, uid, rows, input, now)
    else if (action === 'startTrial' || action === 'takeTrial') {
      const { active, primary, handoff, sequence } = options(db, uid, rows, now)
      if (input.sequence !== sequence) throw Error('CONFLICT')
      if (!active) {
        const slot = action === 'takeTrial' ? handoff : primary
        if (!slot) throw Error('INVALID_STATE')
        claim(db, uid, slot, action === 'takeTrial', now)
      }
    } else throw Error('INVALID_INPUT')
  }
  const { active, primary, handoff, slots, sequence } = options(
    db,
    uid,
    readClaims(db),
    now,
  )
  const done = slots.filter((r) => r.state === 'closed')
  return {
    revision,
    sequence,
    canStart: !!primary,
    canTake: !!handoff,
    total,
    completed: done.length,
    pending: slots.filter((r) => r.state === 'active').length,
    waiting: slots.filter(
      (r) =>
        r.state === 'deferred' ||
        (r.state === 'abandoned' && r.stage === 'handoff'),
    ).length,
    ...(active ? { task: task(active) } : {}),
    scores:
      done.length === total
        ? trialScores(
            done.map((r) => ({
              id: r.case_id,
              method: r.arm,
              label: { decision: r.decision!, clause: r.clause! },
              elapsedMs: r.submitted! - r.started,
              handoff: r.stage === 'handoff',
            })),
            labels,
          )
        : [],
  }
}

export function trials(
  db: DatabaseSync,
  actor: Actor,
  input: Record<string, unknown>,
): TrialReport {
  db.exec('SAVEPOINT timed_trials')
  try {
    const view = execute(db, actor, input)
    db.exec('RELEASE timed_trials')
    return view
  } catch (error) {
    db.exec('ROLLBACK TO timed_trials; RELEASE timed_trials')
    throw error
  }
}
