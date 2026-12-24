import { expect, it } from 'vitest'
import { cases } from '../server/cases'
import { trialScores } from '../server/trialMetrics'
import { trialTargets } from '../server/trialTargets'
import type { Label } from '../shared/assessment'
import type { TrialMethod } from '../shared/trials'

const gold = new Map<string, Label>(
  cases.map(({ id }) => [id, { decision: 'uncertain', clause: 2 }]),
)
const dev = cases.filter((c) => c.split === 'dev')
const evaluation = cases.filter((c) => c.split === 'evaluation')

function observations() {
  function arm(method: TrialMethod) {
    return cases.map(({ id }) => ({
      method,
      id,
      label: { ...gold.get(id)! },
      queueMs: 0 as number | null,
      elapsedMs: 0,
      handoff: false,
      handoffWaitMs: 0,
      reassigned: false,
    }))
  }
  const manual = arm('manual')
  const text = arm('text')
  const rules = arm('rules')
  // Keep each arm in a different order so index-based pairing cannot pass.
  const rows = [...text]
    .reverse()
    .concat(rules.slice(3), rules.slice(0, 3), manual)
  const row = (method: TrialMethod, id: string) =>
    rows.find((r) => r.method === method && r.id === id)!
  return { rows, row }
}

it('pairs queue plus elapsed by case and computes signed savings separately from reduction of medians', () => {
  const { rows, row } = observations()
  const textTotals = [10, 45, 10, 20, 35, 45, 15, 80, 110, 94]
  dev.forEach(({ id }, i) => {
    // Manual mostly waits. Text includes a handoff already inside elapsed.
    row('manual', id).elapsedMs = 1
    row('manual', id).queueMs = 10 * (i + 1) - 1
    Object.assign(row('text', id), {
      elapsedMs: textTotals[i],
      handoff: true,
      handoffWaitMs: 5,
    })
    row('rules', id).elapsedMs = 10 * (i + 2)
  })
  for (const { id } of evaluation) row('rules', id).elapsedMs = 5
  const scores = trialScores(rows, gold)
  expect(scores).toHaveLength(6)
  for (const score of scores.filter((s) => s.method === 'manual'))
    expect(score.paired).toBeNull()
  const paired = (split: 'dev' | 'evaluation', method: TrialMethod) =>
    scores.find((s) => s.split === split && s.method === method)!.paired
  // Sorted savings: -25, -20, 0, 0, 6, 15, 15, 20, 20, 55.
  // Manual median 55 and text median 40 instead differ by 15.
  expect(paired('dev', 'text')).toEqual({
    faster: 6,
    tied: 2,
    slower: 2,
    medianSavingMs: 10.5,
    improved: 0,
    regressed: 0,
    medianReduction: expect.closeTo(15 / 55, 12),
  })
  expect(paired('dev', 'rules')).toEqual({
    faster: 0,
    tied: 0,
    slower: 10,
    medianSavingMs: -10,
    improved: 0,
    regressed: 0,
    medianReduction: expect.closeTo(-10 / 55, 12),
  })
  expect(paired('evaluation', 'text')).toEqual({
    faster: 0,
    tied: 20,
    slower: 0,
    medianSavingMs: 0,
    improved: 0,
    regressed: 0,
    medianReduction: null,
  })
  expect(paired('evaluation', 'rules')).toEqual({
    faster: 0,
    tied: 0,
    slower: 20,
    medianSavingMs: -5,
    improved: 0,
    regressed: 0,
    medianReduction: null,
  })
})

it.each([true, false])(
  'counts only transitions in exact decision and clause correctness (legacy %s)',
  (legacy) => {
    const { rows, row } = observations()
    const [a, b, c, d, e] = evaluation
    row('manual', a.id).label.clause = 1
    row('manual', b.id).label.decision = 'same'
    row('text', c.id).label.clause = 3
    row('rules', d.id).label.decision = 'changed'
    // Both manual and text are wrong for e, despite differing error types.
    row('manual', e.id).label.decision = 'changed'
    row('text', e.id).label.clause = 1
    row('rules', a.id).label.clause = 3
    row('rules', b.id).label.decision = 'changed'
    row('rules', c.id).label.clause = 1
    row('text', dev[0].id).label.decision = 'same'
    if (legacy) for (const r of rows) r.queueMs = null

    const scores = trialScores(rows, gold)
    for (const [split, method, improved, regressed] of [
      ['evaluation', 'text', 2, 1],
      ['evaluation', 'rules', 1, 2],
      ['dev', 'text', 0, 1],
      ['dev', 'rules', 0, 0],
    ] as const) {
      const score = scores.find(
        (s) => s.split === split && s.method === method,
      )!
      expect(score.paired).toEqual({
        improved,
        regressed,
        faster: legacy ? null : 0,
        tied: legacy ? null : split === 'dev' ? 10 : 20,
        slower: legacy ? null : 0,
        medianSavingMs: legacy ? null : 0,
        medianReduction: null,
      })
    }
  },
)

it('withholds every split if even one manual observation is missing and rejects substitutions', () => {
  const { rows, row } = observations()
  const missing = row('manual', evaluation[0].id)
  const partial = rows.filter((r) => r !== missing)
  expect(trialScores(partial, gold)).toEqual([])
  expect(trialTargets(partial, gold)).toEqual([])
  expect(() =>
    trialTargets([...partial, row('manual', dev[0].id)], gold),
  ).toThrow('INVALID_STATE')
  expect(() => trialTargets(rows, new Map())).toThrow('INVALID_STATE')
  expect(() =>
    trialScores([...partial, row('manual', dev[0].id)], gold),
  ).toThrow('INVALID_STATE')
  expect(() =>
    trialScores([...partial, { ...missing, id: 'unknown' }], gold),
  ).toThrow('INVALID_STATE')
})

const target = (
  met: boolean | null,
  changedOnOmission = 0,
  unknownOnOmission = 0,
) => ({
  met,
  changedOnOmission,
  unknownOnOmission,
})

it('tests inclusive evaluation thresholds and omits one matched case across shuffled arms', () => {
  const { rows, row } = observations()
  const labels = new Map(gold)
  evaluation.forEach(({ id }, i) => {
    if (i < 10) {
      labels.set(id, { decision: 'changed', clause: 2 })
      if (i < 9) row('text', id).label.decision = 'changed'
      if (i < 8) row('rules', id).label.decision = 'changed'
    }
    // Citation quality is independent of detection and includes uncertainty.
    if (i === 0) row('text', id).label.clause = 3
    if (i >= 18) row('rules', id).label.clause = 1
    row('manual', id).queueMs = i < 10 ? 8000 : 12000
    // Ten low and ten high totals per arm. Only omitting cases 10–12
    // leaves the low manual median and the high text median together.
    const text = row('text', id)
    text.elapsedMs = 1000
    text.queueMs = i >= 3 && i < 13 ? 5000 : 8000
    text.handoff = true
    text.handoffWaitMs = 500
    row('rules', id).elapsedMs = 7501 // 24.99% reduction, below target
  })
  const expected = [
    {
      method: 'text',
      total: 20,
      detection: target(true, 9), // 9/10 becomes 8/9
      citation: target(true, 19), // 19/20 becomes 18/19
      time: target(true, 3),
    },
    {
      method: 'rules',
      total: 20,
      detection: target(false),
      citation: target(false),
      time: target(false, 10),
    },
  ]
  expect(trialTargets(rows, labels)).toEqual(expected)
  for (const { id } of dev) {
    labels.set(id, { decision: 'changed', clause: 3 })
    row('manual', id).elapsedMs = 1000000
  }
  expect(trialTargets([...rows].reverse(), labels)).toEqual(expected)
})

it('counts transitions to unknown and from a miss to a pass when the manual median changes', () => {
  const { rows, row } = observations()
  const labels = new Map(gold)
  const first = evaluation[0].id
  labels.set(first, { decision: 'changed', clause: 2 })
  row('text', first).label.decision = 'changed'
  evaluation.forEach(({ id }, i) => {
    row('manual', id).elapsedMs = i < 10 ? 0 : 100
    row('rules', id).elapsedMs = 50
  })
  // Omitting any high baseline leaves a zero median. Omitting a low
  // baseline raises the median to 100, enough for rules to pass.
  expect(trialTargets(rows, labels)).toEqual([
    {
      method: 'text',
      total: 20,
      detection: target(true, 1, 1),
      citation: target(true),
      time: target(true, 10, 10),
    },
    {
      method: 'rules',
      total: 20,
      detection: target(false, 1, 1),
      citation: target(true),
      time: target(false, 20, 10),
    },
  ])
})

it('distinguishes no positive cases, a zero baseline and missing legacy queues from misses', () => {
  const { rows } = observations()
  const expected = ['text', 'rules'].map((method) => ({
    method,
    total: 20,
    detection: target(null, 0, 20),
    citation: target(true),
    time: target(null, 0, 20),
  }))
  expect(trialTargets(rows, gold)).toEqual(expected)
  for (const r of rows) {
    r.queueMs = null
    r.elapsedMs = r.method === 'manual' ? 100 : 1
  }
  expect(trialTargets(rows, gold)).toEqual(expected)
})

it('passes detection only after removing either of two missed positives out of nineteen', () => {
  const { rows, row } = observations()
  const labels = new Map(gold)
  evaluation.slice(0, 19).forEach(({ id }, i) => {
    labels.set(id, { decision: 'changed', clause: 2 })
    if (i < 17) row('text', id).label.decision = 'changed'
  })
  expect(trialTargets(rows, labels)[0].detection).toEqual(target(false, 2))
})

it('retains half milliseconds in the total median at the time threshold', () => {
  const { rows, row } = observations()
  evaluation.forEach(({ id }, i) => {
    row('manual', id).elapsedMs = 10000
    row('text', id).elapsedMs = i < 10 ? 7500 : 7501
  })
  // 7500.5 falls just outside the threshold. Removing a high value
  // gives an odd-sized sample with a median of exactly 7500.
  expect(trialTargets(rows, gold)[0].time).toEqual(target(false, 10))
})
