import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { Secret, TOTP } from "otpauth";
import {
  recoveryExpiry,
  revokeRecovery,
  usesActiveCode,
} from "./accountRecovery.js";

function configuredKey() {
  const value = process.env.CURNUL_TOTP_V1_KEY;
  return value && /^[0-9a-f]{64}$/.test(value)
    ? Buffer.from(value, "hex")
    : undefined;
}
function key() {
  const value = configuredKey();
  if (!value) throw Error("NOT_CONFIGURED");
  return value;
}
function aad(workspace: string, uid: string) {
  return Buffer.from(JSON.stringify(["curnul:totp:v1", workspace, uid]));
}
function seal(workspace: string, uid: string, secret: string) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), nonce);
  cipher.setAAD(aad(workspace, uid));
  const body = Buffer.concat([cipher.update(secret, "ascii"), cipher.final()]);
  return Buffer.concat([nonce, body, cipher.getAuthTag()]).toString("base64");
}
function open(workspace: string, uid: string, sealed: string) {
  const encryptionKey = key();
  try {
    const bytes = Buffer.from(sealed, "base64");
    if (bytes.length !== 60 || bytes.toString("base64") !== sealed)
      throw Error();
    const cipher = createDecipheriv(
      "aes-256-gcm",
      encryptionKey,
      bytes.subarray(0, 12),
    );
    cipher.setAAD(aad(workspace, uid));
    cipher.setAuthTag(bytes.subarray(-16));
    return Buffer.concat([
      cipher.update(bytes.subarray(12, -16)),
      cipher.final(),
    ]).toString("ascii");
  } catch {
    throw Error("UNAVAILABLE");
  }
}

function initialized(db: DatabaseSync) {
  return !!db
    .prepare(
      "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='account_totp'",
    )
    .get();
}
function enrollment(db: DatabaseSync, uid: string) {
  if (!initialized(db)) return;
  const row = db.prepare("SELECT * FROM account_totp WHERE uid=?").get(uid);
  if (row && row.active !== 0 && row.active !== 1) throw Error("UNAVAILABLE");
  return row;
}
export function totpState(db: DatabaseSync, uid: string, session?: string) {
  const row = enrollment(db, uid);
  const pending =
    session &&
    row?.active === 0 &&
    row.session === session &&
    Number(row.expires) > Date.now() &&
    recoveryExpiry(db, uid);
  return {
    ...(pending ? { totpPendingUntil: Number(row!.expires) } : {}),
    totpEnabled: row?.active === 1,
    totpAvailable: !!configuredKey(),
  };
}

export function removeTotp(db: DatabaseSync, uid: string) {
  if (initialized(db))
    db.prepare("DELETE FROM account_totp WHERE uid=?").run(uid);
}

export function clearPending(db: DatabaseSync, uid: string) {
  if (initialized(db))
    db.prepare("DELETE FROM account_totp WHERE uid=? AND active=0").run(uid);
}

export function beginTotp(
  db: DatabaseSync,
  workspace: string,
  uid: string,
  session: string,
) {
  if (totpState(db, uid).totpEnabled || !recoveryExpiry(db, uid))
    throw Error("INVALID_STATE");
  const secret = new Secret({ size: 20 }).base32;
  const sealed = seal(workspace, uid, secret);
  db.exec(`CREATE TABLE IF NOT EXISTS account_totp(
    uid TEXT PRIMARY KEY REFERENCES accounts(id), sealed TEXT NOT NULL,
    active INTEGER NOT NULL CHECK(active IN (0,1)), expires INTEGER NOT NULL,
    last_step INTEGER NOT NULL, session TEXT NOT NULL
  ) STRICT`);
  clearPending(db, uid);
  db.prepare(
    "INSERT INTO account_totp(uid,sealed,active,expires,last_step,session) VALUES(?,?,0,?,-1,?)",
  ).run(uid, sealed, Date.now() + 600000, session);
  return secret;
}

// Caller authenticates the password (or bound session for confirmation) and
// commits the shared throttle counter on a rejected proof. No operation below
// can partially consume a token outside the workspace write transaction.
export function verifyTotp(
  db: DatabaseSync,
  workspace: string,
  uid: string,
  mode: "login" | "confirmTotp" | "disableTotp" | "stepUp",
  input: Record<string, unknown>,
  session?: string,
): "password" | "otp" | "disabled" | false {
  const row = enrollment(db, uid);
  const now = Date.now();
  const backup = input.recoveryCode !== undefined && input.recoveryCode !== "";
  if (mode === "confirmTotp") {
    if (
      !row ||
      row.active !== 0 ||
      !session ||
      row.session !== session ||
      Number(row.expires) <= now ||
      !recoveryExpiry(db, uid)
    )
      throw Error("INVALID_STATE");
  } else if (!row || row.active !== 1) {
    if (mode === "disableTotp") throw Error("INVALID_STATE");
    return backup ? false : "password";
  }
  const secret = open(workspace, uid, String(row.sealed));
  if (backup) {
    if (
      (mode !== "login" && mode !== "disableTotp") ||
      (input.otp !== undefined && input.otp !== "") ||
      typeof input.recoveryCode !== "string" ||
      !usesActiveCode(db, uid, input.recoveryCode)
    )
      return false;
    revokeRecovery(db, uid);
  } else {
    const token = input.otp;
    if (typeof token !== "string" || !/^\d{6}$/.test(token)) return false;
    const delta = TOTP.validate({
      token,
      secret,
      algorithm: "SHA1",
      digits: 6,
      period: 30,
      timestamp: now,
      window: 1,
      afterCounter: Number(row.last_step),
    });
    if (delta === null) return false;
    const step = Math.floor(now / 30000) + delta;
    const result = db
      .prepare(
        `UPDATE account_totp SET active=1,expires=0,last_step=?,session=''
      WHERE uid=? AND last_step<?`,
      )
      .run(step, uid, step);
    if (!result.changes) return false;
    if (mode !== "disableTotp") return "otp";
  }
  removeTotp(db, uid);
  return "disabled";
}
