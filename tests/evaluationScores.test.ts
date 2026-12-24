import { expect, it } from 'vitest'
import type { Label } from '../shared/assessment'
import { cases } from '../server/cases'
import { evaluationScores } from '../server/evaluationScores'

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
