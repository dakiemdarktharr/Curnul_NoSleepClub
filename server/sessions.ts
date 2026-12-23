import { createHash } from "node:crypto";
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
