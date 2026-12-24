import { expect, it } from 'vitest'
import { cases } from '../server/cases'
import { trialScores } from '../server/trialMetrics'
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
  expect(() =>
    trialScores([...partial, row('manual', dev[0].id)], gold),
  ).toThrow('INVALID_STATE')
  expect(() =>
    trialScores([...partial, { ...missing, id: 'unknown' }], gold),
  ).toThrow('INVALID_STATE')
})
