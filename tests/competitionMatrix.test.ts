import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { blockers, concurrentShortfall, simulate, tickets } from '../src/engine'

describe('E · T10 · A requires both B and C', () => {
  // Overdue days are scenario metadata only. Ticket models D as an approval,
  // with no native field for document collection or elapsed time.
  type Item = (typeof tickets)[number] & { overdueDays: number }
  const approval = {
    ticket: 'D',
    person: 'Bình',
    source: 1,
    authority: 1,
  } as const

  it.each([false, true])(
    'isolates the document chain (reverse=%s)',
    (reverse) => {
      const queue: Item[] = [
        {
          id: 'A',
          owner: 'An',
          requires: reverse ? ['C', 'B'] : ['B', 'C'],
          overdueDays: 1,
        },
        { id: 'B', owner: 'Duy', requires: ['D'], overdueDays: 2 },
        { id: 'C', owner: 'Chi', done: true, overdueDays: 0 },
        {
          id: 'D',
          owner: 'Bình',
          approval: { source: 1, authority: 1 },
          overdueDays: 3,
        },
        { id: 'E', owner: 'Bình', overdueDays: 30 },
      ]
      if (reverse) queue.reverse()
      const blocked = {
        reason: 'approval',
        path: ['A', 'B', 'D'],
        handoff: 'Bình',
      }
      expect(blockers(queue, 'A')).toEqual(blocked)
      expect(blockers(queue, 'B').reason).toBe('approval')
      expect(blockers(queue, 'A', [{ ...approval, ticket: 'E' }])).toEqual(
        blocked,
      )

      const resolvedE = queue.map((item) =>
        item.id === 'E' ? { ...item, done: true, overdueDays: 0 } : item,
      )
      expect(blockers(resolvedE, 'E').reason).toBe('done')
      expect(blockers(resolvedE, 'A')).toEqual(blocked)
      for (const input of [queue, resolvedE]) {
        expect(blockers(input, 'D', [approval]).reason).toBe('done')
        expect(blockers(input, 'B', [approval]).reason).toBe('ready')
        expect(blockers(input, 'A', [approval])).toEqual({
          reason: 'wait',
          path: ['A', 'B'],
          handoff: 'Duy',
        })
        const finished = input.map((item) =>
          item.id === 'B' ? { ...item, done: true } : item,
        )
        expect(blockers(finished, 'A', [approval]).reason).toBe('ready')
        const reopened = finished.map((item) =>
          item.id === 'C' ? { ...item, done: false } : item,
        )
        expect(blockers(reopened, 'A', [approval])).toEqual({
          reason: 'wait',
          path: ['A', 'C'],
          handoff: 'Chi',
        })
      }
    },
  )
})

describe('F · T11 · forecast without any current tickets', () => {
  const saved = [...tickets]
  beforeEach(() => {
    tickets.length = 0
  })
  afterEach(() => {
    try {
      expect(tickets).toHaveLength(0)
    } finally {
      tickets.splice(0, tickets.length, ...saved)
    }
  })

  it('loses only high-value approval and restores it with Hà', () => {
    const high = 50_000_000
    const coverage = (rows: ReturnType<typeof simulate>) =>
      rows.map(({ step, eligible, blocked }) => [step, eligible, blocked])
    const unchanged = [
      ['create', ['An'], false],
      ['check', ['Duy'], false],
    ]
    expect(coverage(simulate([], false, high))).toEqual([
      ...unchanged,
      ['approve', ['Bình'], false],
    ])
    const gap = simulate(['Bình'], false, high)
    expect(coverage(gap)).toEqual([...unchanged, ['approve', [], true]])
    expect(gap[2].candidates).toEqual([
      { person: 'An', reason: 'conflict' },
      { person: 'Bình', reason: 'absent' },
      { person: 'Chi', reason: 'expired' },
      { person: 'Duy', reason: 'limit' },
    ])
    expect(coverage(simulate(['Bình'], true, high))).toEqual([
      ...unchanged,
      ['approve', ['Hà'], false],
    ])
    expect(coverage(simulate(['Hà', 'Bình'], true, high))).toEqual(
      coverage(gap),
    )
  })

  it.each([false, true])(
    'counts one concurrent vacancy (reverse=%s)',
    (reverse) => {
      const low = 49_999_999
      const single = simulate(['Bình'], false, low)
      expect(single.filter((row) => row.step !== 'create')).toMatchObject([
        { step: 'check', eligible: ['Duy'], blocked: false },
        { step: 'approve', eligible: ['Duy'], blocked: false },
      ])
      const backup = simulate(['Bình'], true, low)
      const none = simulate(
        reverse ? ['Duy', 'Bình'] : ['Bình', 'Duy'],
        false,
        low,
      )
      for (const rows of [single, backup, none]) {
        if (reverse) rows.reverse()
      }
      expect(concurrentShortfall(single)).toBe(1)
      expect(concurrentShortfall(backup)).toBe(0)
      expect(concurrentShortfall(none)).toBe(2)
    },
  )
})
