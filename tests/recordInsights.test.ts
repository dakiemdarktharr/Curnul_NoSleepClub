import { expect, it } from 'vitest'
import type { Item } from '../shared/work'
import { recordInsights } from '../src/recordInsightsData'

const now = Date.parse('2026-12-31T17:00:01Z')
const empty = { pending: 0, changes: 0, verified: 0, declined: 0, expired: 0 }
function item(
  id: string,
  updated: string,
  state: Item['state'] = 'pending',
): Item {
  return {
    id,
    updated,
    state,
    role: 'detect',
    source: 'Synthetic',
    evidence: 'Sample',
    author: 'Sample',
    authorId: 'author',
    title: 'Example',
    version: 1,
    reviewer: '',
    note: '',
    shared: false,
    confirmed: false,
    granted: false,
    history: [],
  }
}

it('includes the exact Vietnam midnight boundary and now, excluding even same-day future updates', () => {
  const data = [
    item('prior', '2026-12-25T16:59:59.999Z'),
    item('start', '2026-12-25T17:00:00Z', 'verified'),
    item('end', '2026-12-31T16:59:59.999Z', 'changes'),
    item('today', '2027-01-01T00:00:00+07:00', 'declined'),
    item('now', '2026-12-31T17:00:01.000Z', 'expired'),
    item('future', '2026-12-31T17:00:01.001Z'),
  ]
  const { buckets, counts, rows } = recordInsights(data, 7, now)
  expect(buckets).toHaveLength(7)
  expect(buckets[0]).toEqual({
    from: '2026-12-26',
    to: '2026-12-26',
    counts: { ...empty, verified: 1 },
    ids: ['start'],
  })
  expect(buckets[5].ids).toEqual(['end'])
  expect(buckets[6]).toEqual({
    from: '2027-01-01',
    to: '2027-01-01',
    counts: { ...empty, expired: 1, declined: 1 },
    ids: ['now', 'today'],
  })
  expect(counts).toEqual({
    ...empty,
    changes: 1,
    verified: 1,
    declined: 1,
    expired: 1,
  })
  expect(rows.map((r) => r.id)).toEqual(['now', 'today', 'end', 'start'])
})

it('chooses the latest eligible update per ID, ignores history and orders time ties by ID', () => {
  const latest = item('b', '2026-12-31T17:00:00Z', 'verified')
  const older = item('b', '2026-12-31T23:30:00+07:00', 'changes')
  const tied = item('a', '2027-01-01T00:00:00+07:00')
  const outside = item('history', '2026-01-01T00:00:00Z')
  outside.history.push({
    at: latest.updated,
    action: 'verify',
    actor: 'sample',
    version: 1,
    note: '',
  })
  const data = Object.freeze([
    latest,
    older,
    tied,
    outside,
    item('b', '2027-01-04T00:00:00Z'),
    item('a', 'invalid'),
  ])
  const result = recordInsights(data, 7, now)
  expect(result).toEqual(recordInsights([...data].reverse(), 7, now))
  expect(result.rows).toEqual([tied, latest])
  expect(result.buckets[6].ids).toEqual(['a', 'b'])
  expect(result.counts).toEqual({ ...empty, pending: 1, verified: 1 })
  expect(
    recordInsights([latest, item('b', latest.updated)], 7, now).rows,
  ).toEqual([latest])
})

it('returns 30 dense independent calendar days across leap February and ignores malformed dates', () => {
  const leap = Date.parse('2024-03-01T00:00:00Z')
  const invalid = [
    '2024-02-30T07:00:00Z',
    '2024-02-29T07:00:00',
    '2024-02-28',
    '2024-02-27T24:00Z',
    'garbage',
    '',
  ]
  const { buckets, counts, rows } = recordInsights(
    invalid.map((stamp, i) => item(String(i), stamp)),
    30,
    leap,
  )
  expect(buckets).toHaveLength(30)
  expect(buckets[0].from).toBe('2024-02-01')
  expect(buckets[28].to).toBe('2024-02-29')
  expect(buckets[29].to).toBe('2024-03-01')
  expect(counts).toEqual(empty)
  expect(rows).toEqual([])
  expect(buckets.every((b) => b.from === b.to && b.ids.length === 0)).toBe(true)
  expect(buckets[0].counts).not.toBe(buckets[1].counts)
})

it('partitions 90 inclusive dates into fifteen consecutive six-day intervals', () => {
  const rows = Array.from({ length: 91 }, (_, i) =>
    item(String(i), new Date(now - i * 86400000).toISOString()),
  )
  const result = recordInsights(rows, 90, now)
  expect(result.buckets).toHaveLength(15)
  expect(result.counts.pending).toBe(90)
  expect(result.rows).toEqual(rows.slice(0, 90))
  expect(result.buckets[0]).toMatchObject({
    from: '2026-10-04',
    to: '2026-10-09',
    ids: ['84', '85', '86', '87', '88', '89'],
  })
  expect(result.buckets[14]).toMatchObject({
    from: '2026-12-27',
    to: '2027-01-01',
    ids: ['0', '1', '2', '3', '4', '5'],
  })
  expect(result.buckets.every((b) => b.counts.pending === 6)).toBe(true)
})
