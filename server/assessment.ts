import type { DatabaseSync } from 'node:sqlite'
import type { Actor } from '../shared/work.js'
import type { Assessment, Label, ReviewCase } from '../shared/assessment.js'
import { cases, caseRevision } from './cases.js'

type Vote = Label & { id: string; actor: string; eligible: number }

function authorized(db: DatabaseSync, actor: Actor) {
  return (
    (actor.role === 'owner' || actor.role === 'reviewer') &&
    !!db
      .prepare('SELECT 1 FROM accounts WHERE id=? AND role=? AND enabled=1')
      .get(actor.id, actor.role)
  )
}

function initialized(db: DatabaseSync) {
  return !!db
    .prepare(
      "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='assessment_locks'",
    )
    .get()
}

function init(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS assessment_votes (
      revision TEXT NOT NULL, case_id TEXT NOT NULL, actor TEXT NOT NULL REFERENCES accounts(id),
      slot INTEGER NOT NULL CHECK(slot BETWEEN 1 AND 3),
      decision TEXT NOT NULL CHECK(decision IN ('changed','same','uncertain')),
      clause INTEGER NOT NULL CHECK(clause BETWEEN 1 AND 3),
      created TEXT NOT NULL,
      PRIMARY KEY(revision,case_id,actor), UNIQUE(revision,case_id,slot)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS assessment_locks (
      revision TEXT PRIMARY KEY, labels TEXT NOT NULL CHECK(json_valid(labels)),
      actor TEXT NOT NULL REFERENCES accounts(id), created TEXT NOT NULL
    ) STRICT;
  `)
}

// Server-side only. Each read returns a new snapshot and does not depend on
// the current membership of people who voted before the set was locked.
export function lockedLabels(db: DatabaseSync): Map<string, Label> | null {
  if (!initialized(db)) return null
  const row = db
    .prepare('SELECT labels FROM assessment_locks WHERE revision=?')
    .get(caseRevision)
  if (!row) return null
  const entries = JSON.parse(String(row.labels))
  if (
    !Array.isArray(entries) ||
    entries.length !== cases.length ||
    entries.some((entry) => !Array.isArray(entry) || entry.length !== 2)
  )
    throw Error('INVALID_STATE')
  const labels = new Map<string, Label>(entries)
  if (cases.some((example) => !labels.has(example.id)))
    throw Error('INVALID_STATE')
  return labels
}

function project(vote: Vote): Label {
  return { decision: vote.decision, clause: vote.clause }
}

function progress(db: DatabaseSync, actor: Actor) {
  const votes = new Map<string, Vote[]>()
  const answers = new Map<string, Label>()
  let current = true
  const locked = lockedLabels(db) !== null
  if (initialized(db)) {
    const rows = db
      .prepare(
        `
      SELECT v.case_id AS id,v.actor,v.decision,v.clause,
        (a.enabled=1 AND a.role IN ('reviewer','owner')) AS eligible
      FROM assessment_votes v LEFT JOIN accounts a ON a.id=v.actor
      WHERE v.revision=? ORDER BY v.case_id,v.slot
    `,
      )
      .all(caseRevision) as Vote[]
    for (const vote of rows) {
      const group = votes.get(vote.id) ?? []
      group.push(vote)
      votes.set(vote.id, group)
      if (vote.eligible !== 1) current = false
    }
  }
  const rows = cases.map((sample): ReviewCase => {
    const group = votes.get(sample.id) ?? []
    const [a, b, resolver] = group
    const own = group.find((v) => v.actor === actor.id)
    const agree = b && a.decision === b.decision && a.clause === b.clause
    const status = !b ? 'open' : agree || resolver ? 'resolved' : 'disputed'
    if (agree || resolver) answers.set(sample.id, project(resolver ?? a))
    // Never merge a database row into the browser response. Even the owner
    // sees only the label they personally submitted, including after locking.
    return {
      ...sample,
      own: own ? project(own) : null,
      status,
      votes: Math.min(2, group.length),
      canLabel: !locked && !own && status === 'open',
      canResolve: !locked && !own && status === 'disputed',
    }
  })
  const view: Assessment = {
    caseRevision,
    cases: rows,
    locked,
    canLock:
      actor.role === 'owner' &&
      !locked &&
      current &&
      cases.length === 30 &&
      answers.size === 30,
  }
  return { view, answers }
}

export function assessment(db: DatabaseSync, actor: Actor): Assessment | null {
  return authorized(db, actor) ? progress(db, actor).view : null
}

function submit(
  db: DatabaseSync,
  actor: Actor,
  input: Record<string, unknown>,
) {
  if (!authorized(db, actor)) throw Error('FORBIDDEN')
  const { action, id, decision, clause } = input
  if (action === 'lockCases' && actor.role !== 'owner') throw Error('FORBIDDEN')
  if (input.caseRevision !== caseRevision) throw Error('CONFLICT')
  init(db)
  const { view, answers } = progress(db, actor)
  if (view.locked) throw Error('INVALID_STATE')
  const at = new Date().toISOString()
  if (action === 'lockCases') {
    if (!view.canLock) throw Error('INVALID_STATE')
    const inserted = db
      .prepare(
        `
      INSERT INTO assessment_locks(revision,labels,actor,created) VALUES(?,?,?,?)
      ON CONFLICT DO NOTHING
    `,
      )
      .run(caseRevision, JSON.stringify([...answers]), actor.id, at)
    if (!inserted.changes) throw Error('CONFLICT')
    return
  }
  if (
    (action !== 'labelCase' && action !== 'resolveCase') ||
    typeof id !== 'string' ||
    (decision !== 'changed' &&
      decision !== 'same' &&
      decision !== 'uncertain') ||
    typeof clause !== 'number' ||
    !Number.isInteger(clause) ||
    clause < 1 ||
    clause > 3
  )
    throw Error('INVALID_INPUT')
  const sample = view.cases.find((c) => c.id === id)
  if (!sample) throw Error('NOT_FOUND')
  if (action === 'labelCase') {
    if (sample.own) throw Error('CONFLICT')
    if (!sample.canLabel) throw Error('INVALID_STATE')
  } else {
    if (sample.own) throw Error('FORBIDDEN')
    if (!sample.canResolve) throw Error('INVALID_STATE')
  }
  // The caller holds a workspace write transaction. SQLite additionally
  // enforces one judgment per actor and one writer per numbered slot.
  const inserted = db
    .prepare(
      `
    INSERT INTO assessment_votes(revision,case_id,actor,slot,decision,clause,created)
    SELECT ?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM assessment_locks WHERE revision=?)
    ON CONFLICT DO NOTHING
  `,
    )
    .run(
      caseRevision,
      id,
      actor.id,
      action === 'resolveCase' ? 3 : sample.votes + 1,
      decision,
      clause,
      at,
      caseRevision,
    )
  if (!inserted.changes) throw Error('CONFLICT')
}

function atomic(db: DatabaseSync, write: () => void) {
  db.exec('SAVEPOINT submit_assessment')
  try {
    write()
    db.exec('RELEASE submit_assessment')
  } catch (error) {
    db.exec('ROLLBACK TO submit_assessment; RELEASE submit_assessment')
    throw error
  }
}

export function assess(
  db: DatabaseSync,
  actor: Actor,
  input: Record<string, unknown>,
): void {
  atomic(db, () => submit(db, actor, input))
}

// Run inside the membership change transaction. A resolution only applies
// to the two judgments that produced that disagreement.
export function invalidateVotes(db: DatabaseSync, uid: string): void {
  if (!initialized(db)) return
  atomic(db, () => {
    if (lockedLabels(db)) return
    const affected = db
      .prepare(
        'SELECT case_id,slot FROM assessment_votes WHERE revision=? AND actor=?',
      )
      .all(caseRevision, uid)
    if (!affected.length) return
    db.exec(`
      CREATE TABLE IF NOT EXISTS assessment_vote_archive (
        revision TEXT NOT NULL, case_id TEXT NOT NULL, actor TEXT NOT NULL,
        slot INTEGER NOT NULL, decision TEXT NOT NULL, clause INTEGER NOT NULL,
        created TEXT NOT NULL, invalidated TEXT NOT NULL, departing TEXT NOT NULL
      ) STRICT
    `)
    const archive = db.prepare(`
      INSERT INTO assessment_vote_archive
        (revision,case_id,actor,slot,decision,clause,created,invalidated,departing)
      SELECT revision,case_id,actor,slot,decision,clause,created,?,?
      FROM assessment_votes WHERE revision=? AND case_id=? AND (actor=? OR slot=3)
    `)
    const remove = db.prepare(
      'DELETE FROM assessment_votes WHERE revision=? AND case_id=? AND (actor=? OR slot=3)',
    )
    const compact = db.prepare(
      'UPDATE assessment_votes SET slot=1 WHERE revision=? AND case_id=? AND slot=2',
    )
    const at = new Date().toISOString()
    for (const row of affected) {
      archive.run(at, uid, caseRevision, row.case_id, uid)
      remove.run(caseRevision, row.case_id, uid)
      if (row.slot === 1) compact.run(caseRevision, row.case_id)
    }
  })
}
