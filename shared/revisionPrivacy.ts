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
