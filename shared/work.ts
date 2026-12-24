export interface Actor {
  id: string
  name: string
  role: 'owner' | 'reviewer' | 'member' | 'viewer'
}

export type WorkRole = 'detect' | 'write' | 'test' | 'approve'
export type WorkAction =
  | 'create'
  | 'revise'
  | 'appeal'
  | 'verify'
  | 'changes'
  | 'decline'
  | 'grant'
  | 'revoke'
  | 'confirm'
  | 'withdraw'
  | 'share'
  | 'unshare'
  | 'export'
  | 'pilotLock'
  | 'projectAccess'
  | 'workspaceAccess'
  | 'restore'
  | 'setDependency'
  | 'setAmount'
  | 'assignReviewer'
  | 'expireEvidence'
  | 'dependencyReopen'
  | 'dependencyRelease'

export interface WorkEvent {
  action: WorkAction
  actor: string
  version: number
  at: string
  note: string
}

export interface Item {
  id: string
  authorId: string
  author: string
  title: string
  role: WorkRole
  source: string
  evidence: string
  version: number
  amount?: number
  assignedReviewer?: string
  appealSourceCurrent?: boolean
  appealExcluded?: string
  appeal?: {
    priorReviewerId?: string
    reason: 'role' | 'evidence' | 'procedure'
  }
  projectId?: string
  linked?: boolean
  state: 'pending' | 'changes' | 'verified' | 'declined' | 'expired'
  reviewer: string
  note: string
  confirmed: boolean
  granted: boolean
  shared: boolean
  updated: string
  history: WorkEvent[]
}

export interface Credential {
  name: string
  role: WorkRole
  version: number
}

export interface WorkSnapshot {
  items: Item[]
  credentials: Credential[]
}

export interface WorkResult {
  id: string
  version: number
  credential?: Credential
}
