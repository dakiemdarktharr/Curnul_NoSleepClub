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
