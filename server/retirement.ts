import type { DatabaseSync } from "node:sqlite";

// Run inside the workspace transaction. Keep the identity and any federated
// binding, and record its capacity cost before removing all login material.
export function retireAccount(db: DatabaseSync, uid: string): void {
  if (
    !db
      .prepare("SELECT 1 FROM accounts WHERE id=? AND enabled=0 AND role<>'owner'")
      .get(uid)
  )
    throw Error("INVALID_STATE");
  db.exec(`CREATE TABLE IF NOT EXISTS retired_accounts (
    uid TEXT PRIMARY KEY REFERENCES accounts(id)
  ) STRICT`);
  db.prepare("INSERT OR IGNORE INTO retired_accounts(uid) VALUES(?)").run(uid);
  db.prepare(
    "UPDATE accounts SET salt='',secret='',failures=0,blockedUntil=0 WHERE id=?",
  ).run(uid);
}

// Older removals left credentials behind. Restored identities already have
// empty credentials and must remain exempt from the new workspace's quota.
export function scrubRetiredAccounts(db: DatabaseSync): number {
  const rows = db
    .prepare(
      `SELECT id FROM accounts WHERE enabled=0 AND role<>'owner'
       AND (salt<>'' OR secret<>'')`,
    )
    .all();
  for (const row of rows) retireAccount(db, String(row.id));
  return rows.length;
}
