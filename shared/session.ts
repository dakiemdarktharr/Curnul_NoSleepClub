import type { FeedRow, ImportStats } from "./import";
import type { Actor, WorkSnapshot, Credential, WorkRole } from "./work";
export type SlotReply = {
  item: string;
  booking: string;
  start: number;
  status: "pending" | "accepted" | "declined";
};
export type ReviewAvailability = {
  uid: string;
  revision: number;
  checkedAt: number;
  starts: number[];
  manual?: true;
};
export type ActivityEvent = {
  day: string;
  at: string;
  itemId: string;
  outcome: string;
  action: import("./work").WorkAction;
  performed: boolean;
  role: import("./work").WorkRole;
  title: string;
  verified: boolean;
};
export type Dependency = {
  id: string;
  blocked: boolean;
  missing?: number;
  requires?: string[];
  cycle?: string[];
};
export type SopRule = { value: number; op: "≥" | ">" };
export type SopRules = { before: SopRule; after: SopRule };
export type SopPlanResult = {
  complete: boolean;
  assignments: { id: string; start: number; reviewers: string[] }[];
};
export interface WorkspaceData extends WorkSnapshot {
  sopPlan?: {
    rules: SopRules;
    before: SopPlanResult;
    after: SopPlanResult;
    preview?: string;
  };
  pairDeclines?: { item: string; start: number }[];
  pairs?: {
    item: string;
    cosigned: boolean;
    booking?: string;
    secondary?: string;
    start?: number;
  }[];
  cosignTasks?: {
    id: string;
    title: string;
    evidence: string;
    source: string;
    role: WorkRole;
    amount: number;
    version: number;
    booking: string;
    start: number;
    validUntil?: number;
    cosigned: boolean;
  }[];
  dependencies?: Dependency[];
  pilot: { locked: boolean; revision: number };
  pilotReview?: {
    eligible: number;
    pendingUntil: number | null;
    organization?: true;
  };
  pilotOrganization?: true;
  pilotUpgrade?: true;
  pilotCandidates?: number;
  storage?: {
    bytes: number;
    ordinaryLimit: number;
    sessionLimit: number;
    limit: number;
  };
  feedSync?: {
    release: 1 | 2 | 3 | 4;
    at: string;
    ticket: ImportStats;
    sop: ImportStats;
    rows?: FeedRow[];
  };
  feedComparison?: Record<string, { version: number; withdrawn: boolean } | null>;
  projects: {
    id: string;
    name: string;
    revision?: number;
    role: Actor["role"];
    controlled?: boolean;
    sopRefreshAt?: number;
    sopQueue?: {
      id: string;
      amount: number | null;
      eligible: number | null;
      schedule?: {
        single: number | null;
        pair: number | null;
        unknown: number;
        primaryUnknown: boolean;
        blocked: boolean;
      };
    }[];
    authorities?: {
      uid: string;
      role: WorkRole;
      limit: number;
      expires: number;
      checkedAt?: number;
      maxAgeHours?: number;
    }[];
    memberRoles?: Record<string, Actor["role"]>;
    memberIds?: string[];
  }[];
  costHistory?: import("./costScenario").CostSnapshot[];
  recognition?: import("./recognition").RecognitionRow[];
  privacyTasks?: import("./revisionPrivacy").PrivacyCase[];
  privacyCases?: import("./revisionPrivacy").PrivacyCase[];
  revisionPrivacy?: import("./revisionPrivacy").RevisionPrivacy;
  reviewReport?: import("./reviewReport").ReviewReport;
  assessment?: import("./assessment").Assessment;
  trial?: import("./trials").TrialReport;
  activity?: ActivityEvent[];
  nominations: {
    id: string;
    uid: string;
    role: import("./work").WorkRole;
    title: string;
    state:
      "offered" | "accepted" | "declined" | "inquiry" | "cancelled" | "expired";
    reason: string;
    itemId: string;
    linkId?: string;
    projectId?: string;
  }[];
  sessionTag: string;
  code: string;
  organization: string;
  actor: Actor;
  inbox: {
    withdrawn?: { id: string; source: "ticket" | "sop"; version: number }[];
    pending: {
      source: "ticket" | "sop";
      id: string;
      title: string;
      version: number;
    }[];
    changes: {
      source: "ticket" | "sop";
      id: string;
      before: string;
      after: string;
      version: number;
      at: string;
    }[];
    revision: number;
    links: { ticket: string; sop: string; linkId: string }[];
    history: {
      ticket: string;
      sop: string;
      reason: "source_changed" | "wrong_pair" | "duplicate" | "other";
      at: string;
    }[];
  } | null;
  federated?: boolean;
  canSwitchWorkspace?: true;
  federatedIds?: string[];
  suspendedReviewerIds?: string[];
  totpPendingUntil?: number;
  totpEnabled: boolean;
  totpAvailable: boolean;
  recoveryExpires?: number;
  recoveryRevision?: string;
  activeInviteCount?: number;
  sessions: { id: string; current: boolean; expires: number }[];
  assignedSlots?: { item: string; start: number }[];
  slotReplies?: SlotReply[];
  slotNotices?: { id: string; start: number }[];
  declinedSlots?: { item: string; start: number }[]; // owner only
  availability?: ReviewAvailability[];
  slots: {
    booking: string;
    item: string;
    reviewer: string;
    start: number;
    secondary?: string;
  }[];
  members: Actor[]; // owner only
  // Team-wide counts only. Never associate a blind review with a member.
  reviewImpact?: { unlockedVotes: number; activeClaims: number };
  memberAccess?: Record<string, string>; // owner-only snapshot for membership changes
  memberSessionGuards?: Record<string, string>; // owner-only confirmation for forced sign-out
  audit: { at: string; actor: string; action: string; target: string }[]; // owner only
  vnptReady: boolean;
  signing: boolean;
}
export type ResponseData =
  | {
      ok: true;
      workspace: WorkspaceData | null;
      stats?: ImportStats;
      invite?: string;
      recoveryCode?: string;
      totpSecret?: string;
      wallet?:
        | import("./wallet").Wallet
        | import("./receipt").PortableReceipt
        | import("./receipt").Receipt
        | import("./receipt").StatusReceipt;
      statusCheck?: {
        credential: Credential;
        expires: number;
        checkedAt: number;
      } | null;
      credential?: Credential;
      ai?: string;
    }
  | { ok: false; error: string };
