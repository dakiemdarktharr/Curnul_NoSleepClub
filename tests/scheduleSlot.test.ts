import { expect, test } from 'vitest'
import { scheduleSlot } from '../src/scheduleSlot'
const paused = {
  single: null,
  pair: null,
  unknown: 1,
  primaryUnknown: false,
  blocked: false,
}
test('a missing alternate cannot override a known unavailable assignee', () => {
  for (const n of [1, 2]) {
    expect(scheduleSlot(n, 2, paused, true).kind).toBe(2)
    expect(scheduleSlot(n, 2, paused, false).kind).toBe(3)
    expect(
      scheduleSlot(n, 2, { ...paused, primaryUnknown: true }, true).kind,
    ).toBe(3)
  }
})
test('a missing second declaration matters when the assigned primary has an opening', () => {
  const schedule = { ...paused, single: 1800000 }
  expect(scheduleSlot(1, 2, schedule, true)).toEqual({ kind: 0, time: 1800000 })
  expect(scheduleSlot(2, 2, schedule, true).kind).toBe(3)
  expect(scheduleSlot(2, 1, schedule, true).kind).toBe(1)
  expect(scheduleSlot(2, 2, { ...schedule, blocked: true }, true).kind).toBe(4)
})
