import { expect, it } from 'vitest'
import { planSop, retainSopWindows } from '../server/planSop'

type Ticket = Parameters<typeof planSop>[0][number]
const start = Date.UTC(2027, 0, 1, 8)
const slot = (index: number, ...reviewers: string[]) => ({
  start: start + index * 1800000,
  reviewers,
})

// Enumerate all subsets at each window, including the choice to skip a
// ticket. The oracle compares objective values, independently of tie order.
function exhaustive(tickets: Ticket[]) {
  let best = { count: 0, sum: 0 }
  function visit(i: number, occupied: string[], count: number, sum: number) {
    if (i === tickets.length) {
      if (count > best.count || (count === best.count && sum < best.sum))
        best = { count, sum }
      return
    }
    visit(i + 1, occupied, count, sum)
    const ticket = tickets[i]
    for (const { start, reviewers } of ticket.windows) {
      for (let mask = 1; mask < 2 ** reviewers.length; mask++) {
        const team = reviewers.filter((_, j) => mask & (1 << j))
        if (team.length !== ticket.demand) continue
        if (ticket.primary && !team.includes(ticket.primary)) continue
        const keys = team.map((uid) => uid + '/' + start)
        if (keys.some((k) => occupied.includes(k))) continue
        visit(i + 1, occupied.concat(keys), count + 1, sum + start)
      }
    }
  }
  visit(0, [], 0, 0)
  return best
}

function validate(tickets: Ticket[], result: ReturnType<typeof planSop>) {
  const used = new Set<string>()
  const scheduled = new Set<string>()
  let sum = 0
  for (const { id, start, reviewers } of result.assignments) {
    expect(scheduled.has(id)).toBe(false)
    scheduled.add(id)
    const ticket = tickets.find((t) => t.id === id)!
    const window = ticket.windows.find((w) => w.start === start)!
    expect(reviewers).toHaveLength(ticket.demand)
    if (ticket.primary) expect(reviewers).toContain(ticket.primary)
    for (const reviewer of reviewers) {
      expect(window.reviewers).toContain(reviewer)
      const key = reviewer + '/' + start
      expect(used.has(key)).toBe(false)
      used.add(key)
    }
    sum += start
  }
  return { count: scheduled.size, sum }
}

function reverseInput(tickets: Ticket[]) {
  return [...tickets].reverse().map((ticket) => ({
    ...ticket,
    windows: [...ticket.windows].reverse().map((w) => ({
      start: w.start,
      reviewers: [...w.reviewers].reverse(),
    })),
  }))
}

it('matches exhaustive search on small mixed schedules without mutating or depending on input order', () => {
  expect(planSop([])).toEqual({ complete: true, assignments: [] })
  const people = ['a', 'b', 'c']
  let seed = 781
  const random = (bound: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return Math.floor((seed / 2 ** 32) * bound)
  }
  for (let i = 0; i < 80; i++) {
    const tickets: Ticket[] = Array.from({ length: 4 }, (_, j) => ({
      id: 'case-' + j,
      demand: random(2) ? 1 : 2,
      ...(random(2) && { primary: people[random(3)] }),
      windows: [0, 1, 2].map((s) =>
        slot(s, ...people.filter(() => random(3) !== 0)),
      ),
    }))
    const original = structuredClone(tickets)
    const expected = exhaustive(tickets)
    const result = planSop(tickets)
    expect(tickets).toEqual(original)
    expect(result.complete).toBe(true)
    expect(validate(tickets, result)).toEqual(expected)
    expect(planSop(reverseInput(tickets))).toEqual(result)
  }
})

it('moves a pair to a later shared window so both early single reviews fit', () => {
  const tickets: Ticket[] = [
    {
      id: 'pair',
      demand: 2,
      primary: 'a',
      windows: [slot(0, 'a', 'b'), slot(1, 'b', 'c'), slot(2, 'a', 'b')],
    },
    { id: 'one', demand: 1, windows: [slot(0, 'a')] },
    { id: 'two', demand: 1, windows: [slot(0, 'b')] },
    { id: 'empty', demand: 1, windows: [] },
  ]
  const result = planSop(tickets)
  expect(result.complete).toBe(true)
  expect(validate(tickets, result)).toEqual({
    count: 3,
    sum: 3 * start + 3600000,
  })
  expect(result.assignments.find((x) => x.id === 'pair')?.start).toBe(
    slot(2).start,
  )
  tickets[0].windows = [slot(0, 'a', 'b')]
  const limited = planSop(tickets)
  expect(validate(tickets, limited)).toEqual({ count: 2, sum: 2 * start })
})

it('minimizes sum of ticket starts without weighting a pair twice', () => {
  const tickets: Ticket[] = [
    { id: 'pair', demand: 2, windows: [slot(0, 'a', 'b'), slot(2, 'a', 'b')] },
    { id: 'one', demand: 1, windows: [slot(0, 'a'), slot(3, 'a')] },
  ]
  const result = planSop(tickets)
  expect(result.complete).toBe(true)
  expect(validate(tickets, result)).toEqual({
    count: 2,
    sum: 2 * start + 3600000,
  })
})

it('never counts duplicate reviewer IDs as separate capacity or combines different half-hours', () => {
  expect(
    planSop([
      { id: 'pair', demand: 2, windows: [slot(0, 'a', 'a'), slot(1, 'b')] },
      { id: 'primary', demand: 1, primary: 'c', windows: [slot(0, 'a', 'b')] },
    ]),
  ).toEqual({ complete: true, assignments: [] })
})

it('returns a deterministic feasible partial plan on budget exhaustion without claiming optimality', () => {
  const tickets: Ticket[] = Array.from({ length: 12 }, (_, index) => ({
    id: String(index),
    demand: index % 2 ? 1 : 2,
    windows: [0, 1, 2].map((s) => slot(s, 'a', 'b', 'c')),
  }))
  const result = planSop(tickets, 0)
  expect(result.complete).toBe(false)
  expect(result.assignments.length).toBeGreaterThan(0)
  validate(tickets, result)
  expect(planSop(reverseInput(tickets), 0)).toEqual(result)
})

it('preserves later pair opportunities and labels memory cuts conservatively', () => {
  const windows = [
    slot(0, 'a'),
    slot(1, 'a'),
    slot(2, 'b'),
    slot(3, 'a', 'b'),
    slot(4, 'b', 'c'),
    slot(5, 'b', 'c'),
  ]
  expect(retainSopWindows([...windows].reverse(), 2)).toEqual({
    kept: [windows[0], windows[1], windows[3], windows[4]],
    truncated: { 1: false, 2: false },
  })
  expect(retainSopWindows(windows, 2, 2)).toEqual({
    kept: [windows[0], windows[3]],
    truncated: { 1: true, 2: true },
  })
  expect(retainSopWindows(windows.slice(0, 3), 2, 2).truncated).toEqual({
    1: true,
    2: false,
  })
  expect(retainSopWindows(windows, 2, 8).truncated).toEqual({
    1: false,
    2: true,
  })
})
