import { cases } from './cases.js'
import type { Label } from '../shared/assessment.js'
import type { TrialMethod, TrialScore } from '../shared/trials.js'

export type Observation = {
  id: string
  method: TrialMethod
  label: Label
  elapsedMs: number
  handoff: boolean
  queueMs: number | null
  handoffWaitMs: number
  reassigned: boolean
}
const methods: TrialMethod[] = ['manual', 'text', 'rules']
function valid(label?: Label): label is Label {
  return (
    !!label &&
    ['changed', 'same', 'uncertain'].includes(label.decision) &&
    [1, 2, 3].includes(label.clause)
  )
}

const duration = (value: number) => Number.isSafeInteger(value) && value >= 0
function exact(label: Label, gold: Label) {
  return label.decision === gold.decision && label.clause === gold.clause
}
function mean(values: number[]) {
  if (!values.length) return null
  const sum = values.reduce((a, b) => a + b, 0)
  if (!Number.isSafeInteger(sum)) throw Error('INVALID_STATE')
  return sum / values.length
}
function distribution(times: number[]) {
  times.sort((a, b) => a - b)
  const n = times.length
  return {
    mean: mean(times),
    median: n
      ? (times[Math.floor((n - 1) / 2)] + times[Math.floor(n / 2)]) / 2
      : null,
    p90: n ? times[Math.ceil(0.9 * n) - 1] : null,
  }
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
      typeof row.id !== 'string' ||
      !methods.includes(row.method) ||
      keyed.has(key) ||
      !duration(row.elapsedMs) ||
      (row.queueMs === null) !== (rows[0].queueMs === null) ||
      (row.queueMs !== null &&
        (!duration(row.queueMs) || !duration(row.queueMs + row.elapsedMs))) ||
      typeof row.reassigned !== 'boolean' ||
      !duration(row.handoffWaitMs) ||
      row.handoffWaitMs > row.elapsedMs ||
      (!row.handoff && row.handoffWaitMs !== 0) ||
      typeof row.handoff !== 'boolean' ||
      !valid(row.label)
    )
      throw Error('INVALID_STATE')
    keyed.set(key, row)
  }
  return (['dev', 'evaluation'] as const).flatMap((split) =>
    methods.map((method) => {
      const times: number[] = []
      const totals: number[] = []
      const delays: number[] = []
      const waits: number[] = []
      const manualTotals: number[] = []
      const savings: number[] = []
      let improved = 0
      let regressed = 0
      const s: TrialScore = {
        method,
        split,
        paired: null,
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
        reassignments: 0,
        handoffWaitMeanMs: null,
        queueMeanMs: null,
        totalMeanMs: null,
        totalMedianMs: null,
        totalP90Ms: null,
        meanMs: null,
        medianMs: null,
        p90Ms: null,
      }
      for (const c of cases) {
        if (c.split !== split) continue
        const gold = labels.get(c.id)
        const r = keyed.get(c.id + '/' + method)
        const manual = keyed.get(c.id + '/manual')
        if (!r || !manual || !valid(gold)) throw Error('INVALID_STATE')
        if (method !== 'manual') {
          const wasCorrect = exact(manual.label, gold)
          const isCorrect = exact(r.label, gold)
          if (isCorrect && !wasCorrect) improved++
          if (!isCorrect && wasCorrect) regressed++
        }
        times.push(r.elapsedMs)
        s.total++
        s.completed++
        if (r.queueMs !== null) {
          delays.push(r.queueMs)
          const time = r.queueMs + r.elapsedMs
          totals.push(time)
          if (method !== 'manual' && manual.queueMs !== null) {
            const baseline = manual.queueMs + manual.elapsedMs
            manualTotals.push(baseline)
            savings.push(baseline - time)
          }
        }
        if (r.handoff) {
          s.handoffs++
          waits.push(r.handoffWaitMs)
        }
        if (r.reassigned) s.reassignments++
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
      // Quantiles of end-to-end times must be computed on paired observations.
      const elapsed = distribution(times)
      const total = distribution(totals)
      s.meanMs = elapsed.mean
      s.medianMs = elapsed.median
      s.p90Ms = elapsed.p90
      s.queueMeanMs = mean(delays)
      s.totalMeanMs = total.mean
      s.totalMedianMs = total.median
      s.totalP90Ms = total.p90
      s.handoffWaitMeanMs = mean(waits)
      if (method !== 'manual') {
        // Pair before sorting. The median saving and the reduction in the
        // two medians can differ even in sign.
        const baseline = distribution(manualTotals).median
        s.paired = {
          faster: savings.length ? savings.filter((x) => x > 0).length : null,
          tied: savings.length ? savings.filter((x) => x === 0).length : null,
          slower: savings.length ? savings.filter((x) => x < 0).length : null,
          medianSavingMs: distribution(savings).median,
          improved,
          regressed,
          medianReduction:
            baseline !== null && baseline > 0 && total.median !== null
              ? 1 - total.median / baseline
              : null,
        }
      }
      return s
    }),
  )
}
