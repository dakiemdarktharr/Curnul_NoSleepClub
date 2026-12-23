import { createHash, randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

const lifetime = 30 * 24 * 60 * 60 * 1000;

function initialized(db: DatabaseSync) {
  return !!db
    .prepare(
      "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='account_recovery'",
    )
    .get();
}

function digest(code: string) {
  return createHash("sha256")
    .update("curnul:account-recovery:v1:")
    .update(code)
    .digest("hex");
}

export function recoveryExpiry(
  db: DatabaseSync,
  uid: string,
): number | undefined {
  if (!initialized(db)) return;
  const row = db
    .prepare("SELECT expiry FROM account_recovery WHERE uid=? AND expiry>?")
    .get(uid, Date.now());
  return row ? Number(row.expiry) : undefined;
}

export function issueRecovery(db: DatabaseSync, uid: string) {
  db.exec(`CREATE TABLE IF NOT EXISTS account_recovery (
    uid TEXT PRIMARY KEY REFERENCES accounts(id),
    digest TEXT NOT NULL,
    expiry INTEGER NOT NULL
  ) STRICT`);
  const code = randomBytes(32).toString("hex");
  db.prepare(
    `INSERT INTO account_recovery(uid,digest,expiry) VALUES(?,?,?)
    ON CONFLICT(uid) DO UPDATE SET digest=excluded.digest, expiry=excluded.expiry`,
  ).run(uid, digest(code), Date.now() + lifetime);
  return code;
}

export function usesActiveCode(
  db: DatabaseSync,
  uid: string,
  password: string,
) {
  if (!initialized(db)) return false;
  return !!db
    .prepare(
      "SELECT 1 FROM account_recovery WHERE uid=? AND expiry>? AND digest=?",
    )
    .get(uid, Date.now(), digest(password.trim().toLowerCase()));
}

export function revokeRecovery(db: DatabaseSync, uid: string) {
  if (initialized(db))
    db.prepare("DELETE FROM account_recovery WHERE uid=?").run(uid);
}

// Called only inside the password replacement transaction. A failed write
// rolls this deletion back, including when the remote snapshot loses a race.
export function consumeRecovery(
  db: DatabaseSync,
  name: unknown,
  value: unknown,
) {
  const code = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (
    typeof name !== "string" ||
    !name.trim() ||
    name.trim().length > 50 ||
    !/^[0-9a-f]{64}$/.test(code) ||
    !initialized(db)
  )
    throw Error("INVALID_RECOVERY");
  const normalized = name.normalize("NFC").trim().toLowerCase();
  const row = db
    .prepare(
      `DELETE FROM account_recovery
    WHERE uid=(SELECT id FROM accounts WHERE normalized=? AND enabled=1)
    AND digest=? AND expiry>? RETURNING uid`,
    )
    .get(normalized, digest(code), Date.now());
  if (!row) throw Error("INVALID_RECOVERY");
  const account = db
    .prepare("SELECT name,salt,secret FROM accounts WHERE id=?")
    .get(row.uid)!;
  return {
    id: String(row.uid),
    name: String(account.name),
    salt: String(account.salt),
    secret: Buffer.from(String(account.secret), "hex"),
    code,
  };
}
