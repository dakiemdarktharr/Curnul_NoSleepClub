import type { DatabaseSync } from "node:sqlite";
import {
  parseSample,
  type FeedRow,
  type ImportStats,
  type Sample,
} from "../shared/import.js";
import type { Actor } from "../shared/work.js";
import type { WorkspaceData } from "../shared/session.js";
import { inbox, intake } from "./intake.js";
import { reconcile } from "./nominations.js";
import { readFeedReceipt } from "./feedReceipt.js";

const fields = new Set([
  "action",
  "actorId",
  "sessionTag",
  "release",
  "revision",
  "rowCount",
]);

export function checkPull(
  db: DatabaseSync,
  actor: Actor,
  input: Record<string, unknown>,
) {
  if (actor.role !== "owner") throw Error("FORBIDDEN");
  const { release } = input;
  if (
    Object.keys(input).some((k) => !fields.has(k)) ||
    (release !== 1 && release !== 2 && release !== 3 && release !== 4)
  )
    throw Error("INVALID_INPUT");
  checkInbox(db, actor, input);
  return release;
}

export function checkInbox(
  db: DatabaseSync,
  actor: Actor,
  input: Record<string, unknown>,
) {
  const { revision, rowCount } = input;
  if (
    typeof revision !== "number" ||
    !Number.isSafeInteger(revision) ||
    revision < 0 ||
    typeof rowCount !== "number" ||
    !Number.isSafeInteger(rowCount) ||
    rowCount < 0
  )
    throw Error("INVALID_INPUT");
  // New source IDs do not advance the revision. Each link hides exactly
  // two distinct rows. Count explicitly retired IDs too, including unseen withdrawals.
  const current = inbox(db, actor);
  if (
    !current ||
    current.revision !== revision ||
    current.pending.length +
      (current.withdrawn?.length ?? 0) +
      2 * current.links.length !==
      rowCount
  )
    throw Error("STALE_VERSION");
}

// Only called in the service's second write transaction. Both sources,
// reconciliation and the success log commit together or roll back together.
export function importFeeds(
  db: DatabaseSync,
  actor: Actor,
  feeds: { ticket: Sample | Sample[]; sop: Sample | Sample[] },
  release: 1 | 2 | 3 | 4,
) {
  const pages = (source: Sample["source"]) => {
    const batch = feeds[source];
    if (
      release === 4
        ? !Array.isArray(batch) || batch.length !== 2
        : Array.isArray(batch)
    )
      throw Error("INVALID_INPUT");
    const seen = new Set<string>();
    const checked: Sample[] = [];
    for (const value of Array.isArray(batch) ? batch : [batch]) {
      const sample = parseSample(value);
      if (
        sample.source !== source ||
        (release === 4 && sample.rows.length !== 12)
      )
        throw Error("INVALID_INPUT");
      for (const row of sample.rows) {
        if (seen.has(row.id)) throw Error("INVALID_INPUT");
        seen.add(row.id);
      }
      checked.push(sample);
    }
    return checked;
  };
  // Validate both batches before staging. Preserve the manual import ceiling per page.
  const ticket = pages("ticket");
  const sop = pages("sop");
  const rows: FeedRow[] = [];
  const stage = (batch: Sample[]) => {
    const total = { added: 0, updated: 0, unchanged: 0, older: 0 };
    for (const sample of batch) {
      const result = intake(db, actor, { action: "import", ...sample }, rows);
      if (!result) throw Error("INVALID_STATE");
      const { added, updated, unchanged, older } = stats(result);
      if (added + updated + unchanged + older !== sample.rows.length)
        throw Error("INVALID_STATE");
      total.added += added;
      total.updated += updated;
      total.unchanged += unchanged;
      total.older += older;
    }
    return total;
  };
  const result = { ticket: stage(ticket), sop: stage(sop) };
  reconcile(db, actor);
  return { summary: result, rows };
}

function stats(value: ImportStats) {
  const { added, updated, unchanged, older } = value;
  if (
    ![added, updated, unchanged, older].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    )
  )
    throw Error("INVALID_STATE");
  return { added, updated, unchanged, older };
}

// Look up only validated receipt IDs. Linked records still exist in intake_events
// even though they are no longer listed in the pending inbox.
export function compareFeedRows(
  db: DatabaseSync,
  actor: Actor,
  rows: FeedRow[],
): WorkspaceData["feedComparison"] {
  if (actor.role !== "owner") return;
  try {
    const lookup = db.prepare(`
      SELECT CASE WHEN typeof(version)='integer' AND version BETWEEN 1 AND 9999
                  THEN version END AS version,
             CASE WHEN typeof(title)='text' THEN title='' END AS withdrawn
      FROM intake_events WHERE source=? AND id=? LIMIT 2`);
    const comparison: NonNullable<WorkspaceData["feedComparison"]> = {};
    for (const { source, id, storedVersion, storedWithdrawn } of rows) {
      const [current, duplicate] = lookup.all(source, id);
      const version = current?.version;
      const withdrawn = current?.withdrawn === 1;
      comparison[id] =
        !duplicate &&
        typeof version === "number" &&
        (current.withdrawn === 0 || current.withdrawn === 1) &&
        (version > storedVersion ||
          (version === storedVersion && withdrawn === storedWithdrawn))
          ? { version, withdrawn }
          : null;
    }
    return comparison;
  } catch {
    // Preserve the original receipt when current intake data is unavailable.
    return;
  }
}

// A restored copy has its own sync history. Read beyond the visible audit page
// and attach details only if they match the latest successful pull.
export function latestFeedSync(db: DatabaseSync, actor: Actor) {
  if (actor.role !== "owner") return;
  const row = db
    .prepare(
      "SELECT rowid AS log_id,at,action,target FROM auth_log WHERE action IN ('pullFeeds','restore') ORDER BY rowid DESC LIMIT 1",
    )
    .get();
  if (row?.action !== "pullFeeds") return;
  try {
    const { release, ticket, sop } = JSON.parse(String(row.target));
    if (release !== 1 && release !== 2 && release !== 3 && release !== 4)
      return;
    const summary = { ticket: stats(ticket), sop: stats(sop) };
    const rows = readFeedReceipt(db, Number(row.log_id), release, summary);
    return {
      release: release as 1 | 2 | 3 | 4,
      at: String(row.at),
      ...summary,
      ...(rows && { rows }),
    };
  } catch {
    return;
  }
}
