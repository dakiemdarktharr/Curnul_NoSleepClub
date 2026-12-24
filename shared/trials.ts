import type { Case, Label } from './assessment'

export type TrialMethod = 'manual' | 'text' | 'rules'
export type TrialTask = Omit<Case, 'split'> & {
  token: string
  method: TrialMethod
  startedAt: number
  handoff: boolean
  hint?: Label | null
}
export type TrialScore = {
  method: TrialMethod
  split: Case['split']
  paired: null | {
    faster: number | null
    tied: number | null
    slower: number | null
    medianSavingMs: number | null
    improved: number
    regressed: number
    medianReduction: number | null
  }
  total: number
  completed: number
  important: number
  detected: number
  missed: number
  falseAlarms: number
  citations: number
  correctCitations: number
  unsafe: number
  handoffs: number
  reassignments: number
  handoffWaitMeanMs: number | null
  queueMeanMs: number | null
  totalMeanMs: number | null
  totalMedianMs: number | null
  totalP90Ms: number | null
  meanMs: number | null
  medianMs: number | null
  p90Ms: number | null
}
export type TrialStopReason = 'critical' | 'privacy' | 'duplicate' | 'unsafe'
export type EvaluationScore = {
  method: 'vnpt' | 'hybrid'
  split: Case['split']
  total: number
  important: number
  detected: number
  missed: number
  falseAlarms: number
  deferred: number
  citations: number
  correctCitations: number
  unsafe: number
}
export type EvaluationTiming = {
  split: Case['split']
  measured: number
  total: number
  medianMs: number | null
  p90Ms: number | null
  failedMeasured: number
}
// Rows are rules outcomes, columns are method outcomes. Both axes use
// exact decision + clause, incorrect definitive answer, deferred to a person.
export type AutomationRow = {
  split: Case['split']
  method: 'text' | 'rules' | 'vnpt' | 'hybrid'
  total: number
  important: number
  detected: number
  citations: number
  correctCitations: number
  falseAlarms: number
  unsafe: number
  matrix: number[][]
}
export const trialThresholds = { detection: 90, citation: 95, time: 25 } as const
export type TargetMetric = {
  met: boolean | null
  changedOnOmission: number
  unknownOnOmission: number
}
export type TrialTarget = {
  method: 'text' | 'rules'
  total: number
  detection: TargetMetric
  citation: TargetMetric
  time: TargetMetric
}
export type TrialReport = {
  targets?: TrialTarget[]
  automation?: AutomationRow[]
  evaluation?: {
    timing?: EvaluationTiming[]
    invoice?: { revision: number; totalVnd: number; billed: number; at: number }
    configChanged?: boolean
    attempted: number
    total: number
    failed: number
    pending: boolean
    scores: EvaluationScore[]
  }
  canStop: boolean
  stopped?: { at: number; reason?: TrialStopReason }
  sequence: number
  releasedAt: number | null
  legacy: boolean
  canRelease: boolean
  revision: string
  canStart: boolean
  canTake: boolean
  pending: number
  waiting: number
  completed: number
  total: number
  task?: TrialTask
  scores: TrialScore[]
}
