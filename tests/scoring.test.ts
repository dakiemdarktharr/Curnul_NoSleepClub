import { it, expect } from 'vitest'
import { cases, families } from '../server/cases'
import { measure, predict } from '../server/scoring'
import type { Case, Label } from '../shared/assessment'
it('keeps synthetic procedure families separate, avoids demo reuse and keeps answers out of inputs', () => {
  const dev = cases.filter((c) => c.split === 'dev'),
    evaluation = cases.filter((c) => c.split === 'evaluation')
  expect(dev).toHaveLength(10)
  expect(evaluation).toHaveLength(20)
  expect(new Set(cases.map((c) => c.id)).size).toBe(30)
  expect(new Set(cases.map((c) => c.before + '|' + c.after)).size).toBe(30)
  const training = new Set(dev.map((c) => families.get(c.id)))
  for (const c of evaluation)
    expect(training.has(families.get(c.id))).toBe(false)
  for (const c of cases) {
    expect(Object.keys(c).sort()).toEqual([
      'after',
      'amount',
      'before',
      'id',
      'split',
    ])
    expect(c.before).not.toEqual(c.after)
    expect(c.before.split('\n')).toHaveLength(3)
    expect(c.amount).not.toBe(50000000)
  }
})
const line = (rule: string) =>
  '§1 Cần người duyệt thứ hai khi số tiền ' + rule + '.'
const base: Case = {
  id: 'a',
  amount: 31000000,
  before: line('từ 31 triệu đồng trở lên'),
  after: line('trên 31 triệu đồng'),
  split: 'evaluation',
}
it('handles equality, nearby values, explicit exceptions and incomplete evidence', () => {
  expect(predict('rules', base)).toEqual({ decision: 'changed', clause: 1 })
  for (const amount of [30999999, 31000001])
    expect(predict('rules', { ...base, amount })?.decision).toBe('same')
  expect(
    predict('rules', {
      ...base,
      after: line('ít nhất 31 triệu đồng, trừ đúng 31 triệu đồng'),
    })?.decision,
  ).toBe('changed')
  expect(
    predict('rules', { ...base, after: line('trên 31? triệu đồng [OCR mờ]') }),
  ).toBeNull()
  expect(
    predict('rules', {
      ...base,
      after: line('trên 31 triệu đồng (xem trang bị thiếu)'),
    }),
  ).toBeNull()
})
it('keeps deferred positives in the denominator and flags definitive claims on uncertain references', () => {
  const labels = new Map<string, Label>([
    ['a', { decision: 'changed', clause: 1 }],
    ['b', { decision: 'uncertain', clause: 1 }],
    ['c', { decision: 'same', clause: 2 }],
  ])
  const samples = [
    { ...base, after: '?' },
    { ...base, id: 'b' },
    { ...base, id: 'c' },
  ]
  expect(measure(samples, labels, 'rules', 'evaluation')).toMatchObject({
    total: 3,
    important: 1,
    detected: 0,
    missed: 1,
    uncertain: 1,
    unsafe: 1,
    deferred: 1,
    falseAlarms: 1,
    citations: 2,
    correctCitations: 1,
  })
  expect(measure(samples, labels, 'text', 'dev').total).toBe(0)
})
