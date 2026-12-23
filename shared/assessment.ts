export type Decision = 'changed' | 'same' | 'uncertain'
export type Label = { decision: Decision; clause: number }
export type Case = {
  id: string
  before: string
  after: string
  amount: number
  split: 'dev' | 'evaluation'
}
export type ReviewCase = Omit<Case, 'split'> & { split?: Case['split'] } & {
  own: Label | null
  status: 'open' | 'disputed' | 'resolved'
  votes: number
  canLabel: boolean
  canResolve: boolean
}
export type Score = {
  method: 'text' | 'rules'
  split: Case['split']
  total: number
  important: number
  detected: number
  missed: number
  falseAlarms: number
  deferred: number
  citations: number
  correctCitations: number
  medianMs: number
  p90Ms: number
  uncertain: number
  unsafe: number
}
export type Assessment = {
  caseRevision: string
  cases: ReviewCase[]
  locked: boolean
  canLock: boolean
  scores?: Score[]
}
