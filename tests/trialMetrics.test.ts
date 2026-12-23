import { it, expect } from 'vitest'
import { cases } from '../server/cases'
import { trialScores } from '../server/trialMetrics'
import type { Label } from '../shared/assessment'
const labels = new Map<string, Label>(
  cases.map((c) => [c.id, { decision: 'uncertain', clause: 1 }]),
)
function samples() {
  const idx = { dev: 0, evaluation: 0 }
  return cases.flatMap((c) => {
    const n = ++idx[c.split]
    return (['manual', 'text', 'rules'] as const).map((method) => ({
      id: c.id,
      method,
      label: { ...labels.get(c.id)! },
      handoff: n === 1,
      handoffWaitMs: n === 1 ? 500 : 0,
      queueMs: (n === 1 ? 100000 : 0) as number | null,
      reassigned: n === 2,
      elapsedMs: n === 10 && c.split === 'dev' ? 90000 : n * 1000,
    }))
  })
}
it('scores matched arms separately with nearest-rank p90, middle pair median and a handoff outlier', () => {
  const rows = samples()
  const scores = trialScores(rows.reverse(), labels)
  expect(scores).toHaveLength(6)
  for (const s of scores) {
    expect(s).toMatchObject({
      unsafe: 0,
      important: 0,
      detected: 0,
      handoffs: 1,
      missed: 0,
    })
    expect(s).toMatchObject(
      s.split === 'dev'
        ? {
            total: 10,
            medianMs: 5500,
            p90Ms: 9000,
            meanMs: 13500,
            correctCitations: 10,
          }
        : {
            total: 20,
            medianMs: 10500,
            p90Ms: 18000,
            meanMs: 10500,
            correctCitations: 20,
          },
    )
  }
})
it('distinguishes misses, false alarms, unsafe conclusions and citation errors', () => {
  const rows = samples()
  const gold = new Map(labels)
  const sampleIds = cases
    .filter((c) => c.split === 'evaluation')
    .map((c) => c.id)
  const [a, b, c, d] = sampleIds
  gold.set(a, { decision: 'changed', clause: 1 })
  gold.set(b, { decision: 'same', clause: 1 })
  gold.set(d, { decision: 'changed', clause: 2 })
  for (const r of rows)
    if (r.method === 'rules' && [b, c, d].includes(r.id))
      r.label.decision = 'changed'
  const scores = trialScores(rows, gold)
  expect(
    scores.find((s) => s.method === 'rules' && s.split === 'evaluation'),
  ).toMatchObject({
    important: 2,
    detected: 1,
    missed: 1,
    falseAlarms: 1,
    unsafe: 1,
    citations: 20,
    correctCitations: 19,
  })
})
it('never publishes partial, repeated or invalid elapsed observations', () => {
  const rows = samples()
  expect(trialScores(rows.slice(1), labels)).toEqual([])
  expect(() => trialScores([rows[1], ...rows.slice(1)], labels)).toThrow(
    'INVALID_STATE',
  )
  rows[0].elapsedMs = -1
  expect(() => trialScores(rows, labels)).toThrow('INVALID_STATE')
})

it('computes paired total quantiles, not sums of separate medians, and does not double-count handoff waiting', () => {
  const summary = trialScores(samples(), labels)
  for (const s of summary.filter((x) => x.split === 'dev')) {
    // elapsed seconds 1..9,90. Only the first observation waited 100s before pickup.
    expect(s).toMatchObject({
      meanMs: 13500,
      queueMeanMs: 10000,
      totalMeanMs: 23500,
      totalMedianMs: 6500,
      totalP90Ms: 90000,
      handoffWaitMeanMs: 500,
      reassignments: 1,
    })
  }
})
it('preserves unknown legacy queue times and distinguishes missing handoffs from zero delay', () => {
  const rows = samples().map((r) => ({
    ...r,
    queueMs: null,
    handoffWaitMs: 0,
    handoff: r.method === 'text',
  }))
  for (const s of trialScores(rows, labels)) {
    expect(s).toMatchObject({
      totalMeanMs: null,
      totalMedianMs: null,
      totalP90Ms: null,
      queueMeanMs: null,
      handoffWaitMeanMs: s.method === 'text' ? 0 : null,
    })
    expect(s.meanMs).not.toBeNull()
  }
})
it('rejects inconsistent timing evidence before exposing totals', () => {
  for (const change of [
    { queueMs: null },
    { queueMs: -1 },
    { queueMs: 0.5 },
    { queueMs: Number.MAX_SAFE_INTEGER },
    { handoffWaitMs: 1001 },
    { handoffWaitMs: -1 },
    { handoff: false, handoffWaitMs: 1 },
  ]) {
    const rows = samples()
    Object.assign(rows[0], change)
    expect(() => trialScores(rows, labels)).toThrow('INVALID_STATE')
  }
})
