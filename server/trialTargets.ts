import type { Label } from '../shared/assessment.js'
import {
  trialThresholds,
  type TargetMetric,
  type TrialTarget,
} from '../shared/trials.js'
import { cases } from './cases.js'
import { trialScores, type Observation } from './trialMetrics.js'

type Pair = { gold: Label; manual: Observation; assisted: Observation }

// Keep half-millisecond medians exact even after cross multiplication.
function twiceMedian(rows: Observation[]) {
  if (!rows.length || rows[0].queueMs === null) return null
  const times = rows.map((r) => r.queueMs! + r.elapsedMs).sort((a, b) => a - b)
  const n = times.length
  return (
    BigInt(times[Math.floor((n - 1) / 2)]) + BigInt(times[Math.floor(n / 2)])
  )
}

function status(pairs: Pair[]) {
  const positives = pairs.filter((p) => p.gold.decision === 'changed')
  const detected = positives.filter(
    (p) => p.assisted.label.decision === 'changed',
  )
  const correct = pairs.filter((p) => p.assisted.label.clause === p.gold.clause)
  const manual = twiceMedian(pairs.map((p) => p.manual))
  const assisted = twiceMedian(pairs.map((p) => p.assisted))
  return {
    detection: positives.length
      ? detected.length * 100 >= positives.length * trialThresholds.detection
      : null,
    citation: correct.length * 100 >= pairs.length * trialThresholds.citation,
    time:
      manual === null || manual === 0n || assisted === null
        ? null
        : assisted * 100n <= manual * BigInt(100 - trialThresholds.time),
  }
}

export function trialTargets(
  rows: Observation[],
  labels: Map<string, Label>,
): TrialTarget[] {
  // Require the same complete, validated matrix as the published scores.
  if (!trialScores(rows, labels).length) return []
  const keyed = new Map(rows.map((r) => [r.id + '/' + r.method, r]))
  const evaluation = cases.filter((c) => c.split === 'evaluation')
  return (['text', 'rules'] as const).map((method) => {
    const pairs = evaluation.map(({ id }) => ({
      gold: labels.get(id)!,
      manual: keyed.get(id + '/manual')!,
      assisted: keyed.get(id + '/' + method)!,
    }))
    const full = status(pairs)
    const omissions = pairs.map((omit) =>
      status(pairs.filter((p) => p !== omit)),
    )
    const metric = (key: keyof typeof full): TargetMetric => ({
      met: full[key],
      changedOnOmission: omissions.filter((s) => s[key] !== full[key]).length,
      unknownOnOmission: omissions.filter((s) => s[key] === null).length,
    })
    return {
      method,
      total: pairs.length,
      detection: metric('detection'),
      citation: metric('citation'),
      time: metric('time'),
    }
  })
}
