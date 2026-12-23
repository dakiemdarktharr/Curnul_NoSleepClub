import type { Actor, WorkSnapshot, Credential } from "./work";
export interface WorkspaceData extends WorkSnapshot {
  sessionTag: string;
  code: string;
  organization: string;
  actor: Actor;
  inbox: {
    pending: { source: "ticket" | "sop"; id: string; title: string }[];
    revision: number;
    links: { ticket: string; sop: string; linkId: string }[];
    history: {
      ticket: string;
      sop: string;
      reason: "wrong_pair" | "duplicate" | "other";
      at: string;
    }[];
  } | null;
  slots: { booking: string; item: string; reviewer: string; start: number }[];
  members: Actor[]; // owner only
  audit: { at: string; actor: string; action: string; target: string }[]; // owner only
  vnptReady: boolean;
}
export type ResponseData =
  | {
      ok: true;
      workspace: WorkspaceData | null;
      invite?: string;
      credential?: Credential;
      ai?: string;
    }
  | { ok: false; error: string };
