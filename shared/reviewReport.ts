import type { WorkRole } from './work.js'

export type Timing = {
  opened: number
  pending: number
  interrupted: number
  completed: number
  measured: number
  medianMs: number | null
  p90Ms: number | null
}
export type ReviewReport = {
  byRole: { role: WorkRole; appeals: Timing; corrections: Timing }[]
  unknownRole: number
  waiting: { id: string; since: string | null }[]
}
