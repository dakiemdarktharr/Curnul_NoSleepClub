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
export type TrialReport = {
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
