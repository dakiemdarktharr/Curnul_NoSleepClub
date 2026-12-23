import type { Actor, WorkSnapshot, Credential } from "./work";
export interface WorkspaceData extends WorkSnapshot {
  sessionTag: string;
  code: string;
  organization: string;
  actor: Actor;
  slots: { item: string; reviewer: string; start: number }[];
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
