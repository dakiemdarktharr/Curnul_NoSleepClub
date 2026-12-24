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

function activeRecovery(db: DatabaseSync, uid: string, now: number) {
  if (!initialized(db)) return;
  return db
    .prepare(
      "SELECT expiry,digest FROM account_recovery WHERE uid=? AND expiry>?",
    )
    .get(uid, now);
}

export function recoveryState(db: DatabaseSync, uid: string) {
  const now = Date.now();
  const row = activeRecovery(db, uid, now);
  if (!row) return;
  // Both code actions cancel pending enrollment across sessions. Bind the
  // sealed generation, never the session or a changing active OTP counter.
  const pending = db
    .prepare(
      "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='account_totp'",
    )
    .get()
    ? db
        .prepare(
          "SELECT sealed FROM account_totp WHERE uid=? AND active=0 AND expires>?",
        )
        .get(uid, now)
    : undefined;
  // Two codes can have the same expiry. Bind the revision to the stored
  // verifier without sending either the verifier or the code to the browser.
  const recoveryExpires = Number(row.expiry);
  const recoveryRevision = createHash("sha256")
    .update(
      JSON.stringify([
        "curnul:recovery-revision:v1",
        uid,
        recoveryExpires,
        row.digest,
        pending?.sealed ?? null,
      ]),
    )
    .digest("hex");
  return { recoveryExpires, recoveryRevision };
}

export function recoveryExpiry(db: DatabaseSync, uid: string) {
  const row = activeRecovery(db, uid, Date.now());
  return row ? Number(row.expiry) : undefined;
}

// Check after authentication, within the same transaction as any OTP use.
// Internal invalidation on password or role changes remains unconditional.
export function checkRecoveryRevision(
  db: DatabaseSync,
  uid: string,
  expected: unknown,
) {
  if (
    expected !== undefined &&
    (typeof expected !== "string" || !/^[a-f0-9]{64}$/.test(expected))
  )
    throw Error("INVALID_INPUT");
  if (expected !== recoveryState(db, uid)?.recoveryRevision)
    throw Error("STALE_VERSION");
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
