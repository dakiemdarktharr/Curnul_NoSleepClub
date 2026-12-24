import type { PrivacyKind } from './privacy.js'

// Counts only. The owner may inspect coverage without downloading past content.
export interface RevisionPrivacy {
  records: number
  flaggedRecords: number
  revisions: number
  flaggedRevisions: number
  unreadable: number
  categories: Record<PrivacyKind, number>
}

export type PrivacyStatus =
  | 'open'
  | 'investigating'
  | 'escalated'
  | 'falseAlarm'
  | 'assigned'
  | 'acknowledged'
  | 'closed'
export interface PrivacyCase {
  id: string
  version: number
  currentVersion: number
  kinds: PrivacyKind[]
  status: PrivacyStatus
  revision: number
  token: string
  dueAt?: number
  canAssign?: true
  changed?: true
}
