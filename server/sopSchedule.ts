import {
  fresh,
  freshnessMs,
  horizonMs,
  slotMs,
} from '../shared/availability.js'
import type { WorkspaceData } from '../shared/session.js'
import type { Item } from '../shared/work.js'
import type { SopTicket } from './planSop.js'

export type ScheduleInput = Partial<
  Pick<
    WorkspaceData,
    'slots' | 'availability' | 'declinedSlots' | 'dependencies'
  >
>
type Project = WorkspaceData['projects'][number]

// Index once for the whole workspace. Every item is a separate what-if,
// so a simulated opening never consumes capacity for another projection.
export function sopScheduler(
  data: ScheduleInput,
  now: number,
  pairDeclines: ReadonlySet<string> = new Set(),
) {
  const blocked = new Set(
    data.dependencies?.filter((d) => d.blocked).map((d) => d.id),
  )
  const declined = new Set(
    data.declinedSlots?.map((s) => s.item + '/' + s.start),
  )
  const bookings = (data.slots ?? []).filter((s) => s.start + slotMs > now)
  const pinned = new Map(bookings.map((s) => [s.item, s]))
  const occupied = new Map(
    bookings.flatMap((s) =>
      [s.reviewer, s.secondary]
        .filter(Boolean)
        .map((uid) => [uid + '/' + s.start, s.item] as const),
    ),
  )
  const declarations = new Map<string, { until: number; starts: Set<number> }>()
  for (const row of data.availability ?? []) {
    if (row.manual || !fresh(row.checkedAt, now)) continue
    declarations.set(row.uid, {
      until: row.checkedAt + freshnessMs,
      starts: new Set(
        row.starts.filter(
          (start) =>
            Number.isSafeInteger(start) &&
            start % slotMs === 0 &&
            start > now &&
            start <= now + horizonMs,
        ),
      ),
    })
  }

  return (
    project: Project,
    item: Item,
    eligible: ReadonlyMap<string, number>,
    windows?: SopTicket['windows'],
  ) => {
    function refresh(at: number) {
      if (
        at > now &&
        (project.sopRefreshAt === undefined || at < project.sopRefreshAt)
      )
        project.sopRefreshAt = at
    }
    const hold = pinned.get(item.id)
    const primary = item.assignedReviewer ?? hold?.reviewer
    const primaryUnknown =
      !!primary && (!eligible.has(primary) || !declarations.has(primary))
    const blockedByDependency = blocked.has(item.id)
    if (hold) refresh(hold.start > now ? hold.start : hold.start + slotMs)
    const counts = new Map<number, number>()
    const candidates = windows && new Map<number, string[]>()
    const primaryStarts = new Set<number>()
    let unknown = 0
    for (const [uid, deadline] of eligible) {
      refresh(deadline)
      const declaration = declarations.get(uid)
      if (!declaration) {
        unknown++
        continue
      }
      refresh(declaration.until)
      if (blockedByDependency || primaryUnknown) continue
      if (hold?.booking === 'legacy' && uid !== primary) continue
      if (hold?.secondary && uid !== primary && uid !== hold.secondary) continue
      for (const start of declaration.starts) {
        if (hold && (hold.start !== start || hold.reviewer !== primary))
          continue
        if (deadline < start + slotMs || declined.has(item.id + '/' + start))
          continue
        if (pairDeclines.has(item.id + '/' + uid + '/' + start)) continue
        const busy = occupied.get(uid + '/' + start)
        if (busy && busy !== item.id) continue
        // The primary must be free at this exact time too. Mark its presence
        // separately so two alternatives can never substitute for it.
        if (uid === primary) primaryStarts.add(start)
        counts.set(start, (counts.get(start) ?? 0) + 1)
        if (candidates) {
          const reviewers = candidates.get(start) ?? []
          reviewers.push(uid)
          candidates.set(start, reviewers)
        }
      }
    }
    let single: number | null = null
    let pair: number | null = null
    for (const [start, count] of counts) {
      if (primary && !primaryStarts.has(start)) continue
      if (windows && candidates)
        windows.push({ start, reviewers: candidates.get(start)! })
      if (single === null || start < single) single = start
      if (count >= 2 && (pair === null || start < pair)) pair = start
    }
    if (single !== null) refresh(single)
    return {
      single,
      pair,
      unknown,
      primaryUnknown,
      blocked: blockedByDependency,
    }
  }
}
