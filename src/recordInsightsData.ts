import type { Item } from '../shared/work'

const dayMs = 86_400_000
const vietnam = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Ho_Chi_Minh',
})

// Do arithmetic on calendar labels, independent of the browser's time zone.
const calendarDay = (at: number) => Date.parse(vietnam.format(at)) / dayMs
const label = (day: number) => new Date(day * dayMs).toISOString().slice(0, 10)
const emptyCounts = (): Record<Item['state'], number> => ({
  pending: 0,
  changes: 0,
  verified: 0,
  declined: 0,
  expired: 0,
})

function timestamp(updated: string) {
  // Require an explicit offset. Date.parse alone also accepts local dates
  // and rolls invalid dates such as February 30 into the next month.
  if (
    !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(
      updated,
    )
  )
    return NaN
  const day = updated.slice(0, 10)
  const ms = Date.parse(day)
  return Number.isFinite(ms) && label(ms / dayMs) === day
    ? Date.parse(updated)
    : NaN
}

export function recordInsights(
  items: readonly Item[],
  span: 7 | 30 | 90,
  now: number,
) {
  const first = calendarDay(now) - span + 1
  const width = span === 90 ? 6 : 1
  const counts = emptyCounts()
  const buckets = Array.from({ length: span / width }, (_, i) => {
    const start = first + i * width
    return {
      from: label(start),
      to: label(start + width - 1),
      counts: emptyCounts(),
      ids: [] as string[],
    }
  })

  const latest = new Map<string, { item: Item; at: number }>()
  for (const item of items) {
    const at = timestamp(item.updated)
    if (!Number.isFinite(at) || at > now) continue
    const previous = latest.get(item.id)
    if (!previous || at > previous.at) latest.set(item.id, { item, at })
  }
  const rows: Item[] = []
  const ordered = [...latest.values()].sort(
    (a, b) =>
      b.at - a.at ||
      (a.item.id < b.item.id ? -1 : a.item.id > b.item.id ? 1 : 0),
  )
  for (const { item, at } of ordered) {
    const bucket = buckets[Math.floor((calendarDay(at) - first) / width)]
    if (!bucket) continue
    rows.push(item)
    counts[item.state]++
    bucket.counts[item.state]++
    bucket.ids.push(item.id)
  }
  return { buckets, counts, rows }
}
