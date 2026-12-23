import type { DatabaseSync } from 'node:sqlite'
import type { Case, Label, Score } from '../shared/assessment.js'
import { cases, caseRevision } from './cases.js'

type DocumentPair = Pick<Case, 'before' | 'after' | 'amount'>
function parse(doc: string, amount: number) {
  const clauses = doc
    .split('\n')
    .filter((line) => line.includes('người duyệt thứ hai'))
  if (clauses.length !== 1) return null
  const match =
    /^§([1-3]) Cần người duyệt thứ hai khi số tiền (từ|ít nhất|không dưới|trên|vượt|lớn hơn|dưới|không quá|tối đa|không vượt) ([1-9]\d*) triệu đồng( trở lên)?(, trừ đúng ([1-9]\d*) triệu đồng)?\.$/.exec(
      clauses[0],
    )
  if (!match || Boolean(match[4]) !== (match[2] === 'từ')) return null
  const threshold = Number(match[3]) * 1000000
  const exception = Number(match[6]) * 1000000
  if (
    !Number.isSafeInteger(threshold) ||
    (match[6] && !Number.isSafeInteger(exception))
  )
    return null
  let needs: boolean
  switch (match[2]) {
    case 'từ':
    case 'ít nhất':
    case 'không dưới':
      needs = amount >= threshold
      break
    case 'trên':
    case 'vượt':
    case 'lớn hơn':
      needs = amount > threshold
      break
    case 'dưới':
      needs = amount < threshold
      break
    default:
      needs = amount <= threshold
  }
  return { clause: Number(match[1]), needs: needs && amount !== exception }
}
export function predict(
  method: Score['method'],
  { before, after, amount }: DocumentPair,
): Label | null {
  if (method === 'text') {
    const old = before.split('\n'),
      next = after.split('\n')
    const index = next.findIndex((line, i) => line !== old[i])
    if (index < 0 || next.length !== old.length) return null
    return { decision: 'changed', clause: index + 1 }
  }
  const a = parse(before, amount),
    b = parse(after, amount)
  if (!a || !b || a.clause !== b.clause) return null
  return {
    decision: a.needs === b.needs ? 'same' : 'changed',
    clause: a.clause,
  }
}
export function measure(
  samples: Case[],
  labels: Map<string, Label>,
  method: Score['method'],
  split: Case['split'],
): Score {
  const score: Score = {
    method,
    split,
    total: 0,
    important: 0,
    detected: 0,
    missed: 0,
    falseAlarms: 0,
    deferred: 0,
    citations: 0,
    correctCitations: 0,
    medianMs: 0,
    p90Ms: 0,
    uncertain: 0,
    unsafe: 0,
  }
  const timings: number[] = []
  for (const { id, before, after, amount, split: group } of samples) {
    if (group !== split) continue
    const reference = labels.get(id)
    if (!reference) throw Error('INVALID_STATE')
    const start = performance.now()
    const p = predict(method, { before, after, amount })
    timings.push(performance.now() - start)
    score.total++
    if (reference.decision === 'changed') {
      score.important++
      if (p?.decision === 'changed') score.detected++
      else score.missed++
    } else if (reference.decision === 'uncertain') {
      score.uncertain++
      if (p) score.unsafe++
    } else if (p?.decision === 'changed') score.falseAlarms++
    if (!p) score.deferred++
    else {
      score.citations++
      if (p.clause === reference.clause) score.correctCitations++
    }
  }
  timings.sort((a, b) => a - b)
  const n = timings.length
  if (n) {
    score.medianMs =
      (timings[Math.floor((n - 1) / 2)] + timings[Math.floor(n / 2)]) / 2
    score.p90Ms = timings[Math.ceil(0.9 * n) - 1]
  }
  return score
}

export function freezeScores(db: DatabaseSync, labels: Map<string, Label>) {
  if (labels.size !== cases.length) throw Error('INVALID_STATE')
  const scores = (['dev', 'evaluation'] as const).flatMap((split) =>
    (['text', 'rules'] as const).map((method) =>
      measure(cases, labels, method, split),
    ),
  )
  db.exec(
    'CREATE TABLE IF NOT EXISTS assessment_scores(revision TEXT PRIMARY KEY, at TEXT NOT NULL, results TEXT NOT NULL, manifest TEXT NOT NULL) STRICT',
  )
  db.prepare('INSERT INTO assessment_scores VALUES(?,?,?,?)').run(
    caseRevision,
    new Date().toISOString(),
    JSON.stringify(scores),
    JSON.stringify(cases),
  )
}
export function frozenScores(db: DatabaseSync): Score[] {
  const row = db
    .prepare('SELECT results FROM assessment_scores WHERE revision=?')
    .get(caseRevision)
  if (!row) throw Error('INVALID_STATE')
  return JSON.parse(String(row.results))
}
