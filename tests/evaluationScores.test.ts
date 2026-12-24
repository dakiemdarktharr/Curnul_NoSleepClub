import { expect, it } from 'vitest'
import type { Label } from '../shared/assessment'
import { cases } from '../server/cases'
import { automationScores, evaluationScores } from '../server/evaluationScores'
import { measure } from '../server/scoring'

// Synthetic references intentionally include errors and unsafe decisions.
// Expected counts below are independent of the rules implementation.
function fixture() {
  return {
    labels: new Map<string, Label>(
      cases.map((c) => [c.id, { decision: 'same', clause: 1 }]),
    ),
    responses: new Map<string, Label | null>(cases.map((c) => [c.id, null])),
  }
}

it('withholds partial results and rejects unknown or missing canonical cases', () => {
  const { labels, responses } = fixture()
  responses.delete('C30')
  expect(evaluationScores(labels, responses)).toEqual([])
  responses.set('foreign', null)
  expect(() => evaluationScores(labels, responses)).toThrow('INVALID_STATE')
  responses.delete('foreign')
  responses.set('C30', null)
  labels.delete('C01')
  expect(() => evaluationScores(labels, responses)).toThrow('INVALID_STATE')
})

it('counts only exact rule agreements and separates decisions from citations', () => {
  const { labels, responses } = fixture()
  labels.set('C01', { decision: 'changed', clause: 1 })
  labels.set('C02', { decision: 'changed', clause: 2 })
  labels.set('C06', { decision: 'uncertain', clause: 1 })
  labels.set('C15', { decision: 'changed', clause: 2 })
  responses.set('C01', { decision: 'changed', clause: 1 })
  responses.set('C02', { decision: 'same', clause: 1 }) // wrong clause
  responses.set('C06', { decision: 'same', clause: 1 }) // unsafe agreement
  responses.set('C10', { decision: 'changed', clause: 3 }) // different decision
  responses.set('C15', { decision: 'uncertain', clause: 2 })
  const scores = evaluationScores(labels, new Map([...responses].reverse()))
  expect(scores).toHaveLength(4)
  const dev = scores.filter((s) => s.split === 'dev')
  expect(dev).toEqual([
    {
      method: 'vnpt',
      split: 'dev',
      total: 10,
      important: 3,
      detected: 1,
      missed: 2,
      falseAlarms: 1,
      deferred: 6,
      citations: 4,
      correctCitations: 2,
      unsafe: 1,
    },
    {
      method: 'hybrid',
      split: 'dev',
      total: 10,
      important: 3,
      detected: 1,
      missed: 2,
      falseAlarms: 0,
      deferred: 8,
      citations: 2,
      correctCitations: 2,
      unsafe: 1,
    },
  ])
  for (const score of scores.filter((s) => s.split === 'evaluation'))
    expect(score).toMatchObject({
      total: 20,
      important: 0,
      deferred: 20,
      citations: 0,
      unsafe: 0,
    })
})

it('defers incomplete rule evidence and includes unavailable positives in missed counts', () => {
  const { labels, responses } = fixture()
  labels.set('C08', { decision: 'uncertain', clause: 2 })
  labels.set('C07', { decision: 'changed', clause: 1 })
  responses.set('C08', { decision: 'changed', clause: 2 }) // blurred OCR
  const scores = evaluationScores(labels, responses).filter(
    (s) => s.split === 'evaluation',
  )
  expect(scores[0]).toMatchObject({
    method: 'vnpt',
    missed: 1,
    deferred: 19,
    unsafe: 1,
    falseAlarms: 0,
  })
  expect(scores[1]).toMatchObject({
    method: 'hybrid',
    missed: 1,
    deferred: 20,
    unsafe: 0,
    citations: 0,
  })
})

it('pairs each prediction with the rules result for the same case and split', () => {
  const { labels, responses } = fixture()
  // Missing responses remain null. An explicit uncertain answer also defers,
  // while a definitive answer on uncertain gold is wrong even on the right clause.
  function pair(id: string, gold: Label, prediction: Label | null) {
    labels.set(id, gold)
    responses.set(id, prediction)
  }
  const changed = (clause: number): Label => ({ decision: 'changed', clause })
  const same = (clause: number): Label => ({ decision: 'same', clause })
  const uncertain = (clause: number): Label => ({
    decision: 'uncertain',
    clause,
  })
  pair('C01', changed(1), changed(1))
  pair('C02', changed(2), same(1))
  pair('C06', uncertain(1), same(1))
  pair('C10', same(1), changed(3))
  pair('C15', changed(2), uncertain(2))

  // Each group covers exact, wrong and deferred bot predictions in order.
  // Rules are exact on the first three, wrong on the next three and unable
  // to parse the last three (blurred text or a missing exception).
  pair('C03', changed(2), changed(2))
  pair('C04', changed(3), changed(2))
  pair('C05', changed(3), uncertain(3))
  pair('C07', same(1), same(1))
  pair('C09', uncertain(2), changed(2))
  pair('C11', changed(2), null)
  pair('C08', changed(2), changed(2))
  pair('C17', same(3), changed(3))
  pair('C25', uncertain(1), uncertain(1))

  const expected = {
    dev: {
      text: [
        [1, 1, 0],
        [1, 7, 0],
        [0, 0, 0],
      ],
      rules: [
        [2, 0, 0],
        [0, 8, 0],
        [0, 0, 0],
      ],
      vnpt: [
        [1, 0, 1],
        [0, 3, 5],
        [0, 0, 0],
      ],
      hybrid: [
        [1, 0, 1],
        [0, 1, 7],
        [0, 0, 0],
      ],
    },
    evaluation: {
      text: [
        [1, 6, 0],
        [0, 9, 0],
        [1, 3, 0],
      ],
      rules: [
        [7, 0, 0],
        [0, 9, 0],
        [0, 0, 4],
      ],
      vnpt: [
        [1, 1, 5],
        [1, 1, 7],
        [1, 1, 2],
      ],
      hybrid: [
        [1, 0, 6],
        [0, 1, 8],
        [0, 0, 4],
      ],
    },
  }
  const rows = automationScores(labels, responses)
  expect(rows).toHaveLength(8)
  expect(
    automationScores(
      new Map([...labels].reverse()),
      new Map([...responses].reverse()),
    ),
  ).toEqual(rows)
  const scores = evaluationScores(labels, responses)
  for (const split of ['dev', 'evaluation'] as const) {
    for (const method of ['text', 'rules', 'vnpt', 'hybrid'] as const) {
      const row = rows.find((r) => r.method === method && r.split === split)!
      const matrix = expected[split][method]
      const score =
        method === 'text' || method === 'rules'
          ? measure(cases, labels, method, split)
          : scores.find((s) => s.method === method && s.split === split)!
      const {
        total,
        important,
        detected,
        citations,
        correctCitations,
        falseAlarms,
        unsafe,
      } = score
      expect(row).toEqual({
        split,
        method,
        total,
        important,
        detected,
        citations,
        correctCitations,
        falseAlarms,
        unsafe,
        matrix,
      })
      expect(matrix.flat().reduce((a, b) => a + b, 0)).toBe(
        split === 'dev' ? 10 : 20,
      )
      expect(matrix.reduce((sum, counts) => sum + counts[2], 0)).toBe(
        score.deferred,
      )
      expect(detected + score.missed).toBe(important)
    }
  }
  const local = rows.filter((r) => r.method === 'rules' || r.method === 'text')
  expect(automationScores(labels)).toEqual(local)
  responses.delete('C30')
  expect(automationScores(labels, responses)).toEqual(local)
  responses.set('unknown', null)
  expect(() => automationScores(labels, responses)).toThrow('INVALID_STATE')
  expect(() => automationScores(labels, new Map([['unknown', null]]))).toThrow(
    'INVALID_STATE',
  )
  expect(() =>
    automationScores(labels, new Map([['C03', changed(4)]])),
  ).toThrow('INVALID_STATE')
  labels.delete('C01')
  expect(() => automationScores(labels)).toThrow('INVALID_STATE')
  labels.set('C01', uncertain(0))
  expect(() => automationScores(labels)).toThrow('INVALID_STATE')
})
