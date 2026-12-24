import { createHash, createHmac } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

// A management handle is distinct from both the stored lookup key and the
// session tag used for request binding. Legacy databases need no new column.
function handle(digest: string) {
  return createHash("sha256")
    .update("curnul-session-id-v1:" + digest)
    .digest("hex")
    .slice(0, 32);
}

function own(db: DatabaseSync, uid: string) {
  return db
    .prepare(
      "SELECT digest,expiry FROM sessions WHERE uid=? AND expiry>? ORDER BY expiry DESC,digest",
    )
    .all(uid, Date.now());
}

export function sessions(db: DatabaseSync, uid: string, currentDigest: string) {
  return own(db, uid)
    .map((row) => ({
      id: handle(String(row.digest)),
      current: row.digest === currentDigest,
      expires: Number(row.expiry),
    }))
    .sort((a, b) => Number(b.current) - Number(a.current));
}

// Bind the confirmation to this owner's session and the exact set of live
// sessions, including suspended staff. Always cover empty sets as well.
export function memberSessionGuards(
  db: DatabaseSync,
  workspace: string,
  ownerCookie: string,
  asOf = Date.now(),
): Record<string, string> {
  const revisions = new Map<string, number>();
  if (
    db
      .prepare(
        "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='workspace_access'",
      )
      .get()
  )
    for (const row of db
      .prepare("SELECT uid,revision FROM workspace_access")
      .iterate())
      revisions.set(String(row.uid), Number(row.revision));
  const guards = new Map<string, ReturnType<typeof createHmac>>();
  for (const row of db
    .prepare("SELECT id,role FROM accounts WHERE enabled=1 AND role!='owner'")
    .iterate()) {
    const id = String(row.id);
    guards.set(
      id,
      createHmac("sha256", ownerCookie).update(
        JSON.stringify([
          "curnul:member-sessions:v1",
          workspace,
          id,
          row.role,
          revisions.get(id) ?? 0,
        ]),
      ),
    );
  }
  for (const row of db
    .prepare(
      "SELECT uid,digest,expiry FROM sessions WHERE expiry>? ORDER BY digest",
    )
    .iterate(asOf))
    guards
      .get(String(row.uid))
      ?.update(JSON.stringify([row.digest, row.expiry]));
  return Object.fromEntries(
    Array.from(guards, ([id, guard]) => [id, guard.digest("hex")]),
  );
}

export function revokeSession(
  db: DatabaseSync,
  uid: string,
  currentDigest: string,
  id: unknown,
) {
  if (typeof id !== "string" || !/^[a-f0-9]{32}$/.test(id))
    throw Error("INVALID_INPUT");
  const target = own(db, uid).find(
    (row) => row.digest !== currentDigest && handle(String(row.digest)) === id,
  );
  if (!target) throw Error("NOT_FOUND");
  db.prepare("DELETE FROM sessions WHERE uid=? AND digest=?").run(
    uid,
    target.digest,
  );
}
