import type { WorkspaceData } from '../shared/session'
type Queue = NonNullable<WorkspaceData['projects'][number]['sopQueue']>
export function scheduleSlot(
  n: number | null,
  eligible: number | null,
  schedule: Queue[number]['schedule'],
  assigned: boolean,
) {
  if (!n || !schedule || eligible === null) return { kind: 3, time: null }
  if (schedule.blocked) return { kind: 4, time: null }
  if (eligible < n) return { kind: 1, time: null }
  const time = n === 2 ? schedule.pair : schedule.single
  if (time !== null) return { kind: 0, time }
  // A missing alternate declaration cannot change a known pause by the required primary.
  const alternateMatters = !assigned || (n === 2 && schedule.single !== null)
  const incomplete =
    schedule.primaryUnknown || (alternateMatters && schedule.unknown > 0)
  return { kind: incomplete ? 3 : 2, time: null }
}
