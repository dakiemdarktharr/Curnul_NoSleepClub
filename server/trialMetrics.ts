import { cases } from './cases.js'
import type { Label } from '../shared/assessment.js'
import type { TrialMethod, TrialScore } from '../shared/trials.js'

type Observation = {
  id: string
  method: TrialMethod
  label: Label
  elapsedMs: number
  handoff: boolean
}
const methods: TrialMethod[] = ['manual', 'text', 'rules']
function valid(label?: Label): label is Label {
  return (
    !!label &&
    ['changed', 'same', 'uncertain'].includes(label.decision) &&
    [1, 2, 3].includes(label.clause)
  )
}

// Never compare unpaired subsets. Assign split membership from the server's
// fixed manifest, never from the client or a submitted decision.
export function trialScores(
  rows: Observation[],
  labels: Map<string, Label>,
): TrialScore[] {
  const expected = cases.length * methods.length
  if (rows.length < expected) return []
  if (rows.length !== expected || labels.size !== cases.length)
    throw Error('INVALID_STATE')
  const keyed = new Map<string, Observation>()
  for (const row of rows) {
    const key = row.id + '/' + row.method
    if (
      keyed.has(key) ||
      !Number.isSafeInteger(row.elapsedMs) ||
      row.elapsedMs < 0 ||
      typeof row.handoff !== 'boolean' ||
      !valid(row.label)
    )
      throw Error('INVALID_STATE')
    keyed.set(key, row)
  }
  return (['dev', 'evaluation'] as const).flatMap((split) =>
    methods.map((method) => {
      const times: number[] = []
      const s: TrialScore = {
        method,
        split,
        total: 0,
        completed: 0,
        important: 0,
        detected: 0,
        missed: 0,
        falseAlarms: 0,
        citations: 0,
        correctCitations: 0,
        unsafe: 0,
        handoffs: 0,
        meanMs: null,
        medianMs: null,
        p90Ms: null,
      }
      for (const c of cases) {
        if (c.split !== split) continue
        const gold = labels.get(c.id)
        const r = keyed.get(c.id + '/' + method)
        if (!r || !valid(gold)) throw Error('INVALID_STATE')
        times.push(r.elapsedMs)
        s.total++
        s.completed++
        if (r.handoff) s.handoffs++
        if (gold.decision === 'changed') {
          s.important++
          if (r.label.decision === 'changed') s.detected++
          else s.missed++
        } else if (gold.decision === 'uncertain') {
          if (r.label.decision !== 'uncertain') s.unsafe++
        } else if (r.label.decision === 'changed') s.falseAlarms++
        // Every final decision, including uncertainty, requires a clause.
        s.citations++
        if (r.label.clause === gold.clause) s.correctCitations++
      }
      times.sort((a, b) => a - b)
      const n = times.length
      if (n) {
        s.meanMs = times.reduce((sum, v) => sum + v, 0) / n
        s.medianMs =
          (times[Math.floor((n - 1) / 2)] + times[Math.floor(n / 2)]) / 2
        s.p90Ms = times[Math.ceil(0.9 * n) - 1]
      }
      return s
    }),
  )
}
