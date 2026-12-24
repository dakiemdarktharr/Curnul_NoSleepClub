import { memberGuard } from "./memberGuard";
import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TOTP } from "otpauth";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { execute } from "../server/service";
import { access } from "../server/storage";
import { verifyTotp } from "../server/mfa";

const password = "Synthetic account sample";
const replacement = "Replacement demo passphrase";
const env = "CURNUL_TOTP_V1_KEY";
const period = 30000;
let now: number, dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "curnul-totp-"));
  now = Date.UTC(2026, 10, 19, 7, 0, 10);
  vi.spyOn(Date, "now").mockImplementation(() => now);
  vi.stubEnv(env, randomBytes(32).toString("hex"));
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true });
});
function token(secret: string, offset = 0) {
  return TOTP.generate({
    secret,
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    timestamp: now + offset * period,
  });
}
const denied = { body: { ok: false, error: "INVALID_LOGIN" } };
function client(result: Awaited<ReturnType<typeof execute>>) {
  if (!result.cookie || !result.body.ok || !result.body.workspace)
    throw Error("Authentication failed");
  const cookie = result.cookie;
  const { actor, sessionTag, code } = result.body.workspace;
  const call = (action: string, fields: object = {}) =>
    execute({ action, actorId: actor.id, sessionTag, ...fields }, cookie, dir);
  const login = (fields: object = {}) =>
    execute(
      { action: "login", name: actor.name, code, password, ...fields },
      "",
      dir,
    );
  const state = async () => {
    const { body } = await call("state");
    if (!body.ok) throw Error("No state");
    return body.workspace;
  };
  const issue = async (fields: object = {}) => {
    const { body } = await call("issueRecovery", {
      currentPassword: password,
      ...fields,
    });
    if (!body.ok || !body.recoveryCode) throw Error("No backup");
    return body.recoveryCode;
  };
  const begin = async () => {
    const { body } = await call("beginTotp", { currentPassword: password });
    if (!body.ok || !body.totpSecret) throw Error("No secret");
    expect(/^[A-Z2-7]{32}$/.test(body.totpSecret)).toBe(true);
    expect(JSON.stringify(body.workspace).includes(body.totpSecret)).toBe(
      false,
    );
    return body.totpSecret;
  };
  const confirm = (secret: string, offset = 0) =>
    call("confirmTotp", { otp: token(secret, offset) });
  const enable = async () => {
    const recoveryCode = await issue();
    const secret = await begin();
    const confirmed = await confirm(secret);
    if (!confirmed.body.ok || !confirmed.body.workspace?.totpEnabled)
      throw Error("Not enabled");
    expect(confirmed.body).not.toHaveProperty("totpSecret");
    return { secret, recoveryCode };
  };
  return { actor, code, call, login, state, issue, begin, confirm, enable };
}
async function register() {
  return client(
    await execute(
      {
        action: "register",
        organization: "Synthetic",
        name: "Demo owner",
        password,
      },
      "",
      dir,
    ),
  );
}

it("requires a configured key, a live backup and an unexpired originating session", async () => {
  const user = await register();
  await access(
    user.code,
    false,
    async (db) => {
      expect(
        db
          .prepare("SELECT name FROM sqlite_schema WHERE name='account_totp'")
          .get(),
      ).toBeUndefined();
    },
    dir,
  );
  await expect(user.begin()).rejects.toThrow("INVALID_STATE");
  await user.issue();
  const key = process.env[env];
  vi.stubEnv(env, "A".repeat(64));
  expect((await user.state())?.totpAvailable).toBe(false);
  await expect(user.begin()).rejects.toThrow("NOT_CONFIGURED");
  vi.stubEnv(env, key);
  const other = client(await user.login());
  const secret = await user.begin();
  expect((await user.state())?.totpPendingUntil).toBe(now + 600000);
  expect(await other.state()).not.toHaveProperty("totpPendingUntil");
  expect((await user.call("state")).body).not.toHaveProperty("totpSecret");
  await expect(other.confirm(secret)).rejects.toThrow("INVALID_STATE");
  now += 600000;
  expect(await user.state()).not.toHaveProperty("totpPendingUntil");
  await expect(user.confirm(secret)).rejects.toThrow("INVALID_STATE");
  const previous = (await other.state())!.recoveryRevision;
  const rotating = await user.begin();
  const pendingRevision = (await other.state())!.recoveryRevision;
  expect(pendingRevision).toMatch(/^[a-f0-9]{64}$/);
  expect(pendingRevision).not.toBe(previous);
  await expect(other.issue({ expectedRecovery: previous })).rejects.toThrow(
    "STALE_VERSION",
  );
  expect((await user.state())?.totpPendingUntil).toBe(now + 600000);
  await other.issue({ expectedRecovery: pendingRevision });
  expect(await user.state()).not.toHaveProperty("totpPendingUntil");
  await expect(user.confirm(rotating)).rejects.toThrow("INVALID_STATE");
  await user.begin();
  const earlier = (await other.state())!.recoveryRevision;
  const revoked = await user.begin();
  const expectedRecovery = (await other.state())!.recoveryRevision;
  expect(expectedRecovery).not.toBe(earlier);
  await expect(
    other.call("revokeRecovery", { expectedRecovery: earlier }),
  ).rejects.toThrow("STALE_VERSION");
  expect((await user.state())?.totpPendingUntil).toBe(now + 600000);
  await other.call("revokeRecovery", { expectedRecovery });
  expect(await user.state()).not.toHaveProperty("totpPendingUntil");
  await expect(user.confirm(revoked)).rejects.toThrow("INVALID_STATE");
  await user.issue();
  const pending = await user.begin();
  await other.call("revokeOthers");
  await expect(user.confirm(pending)).rejects.toThrow("UNAUTHORIZED");
  await expect(other.confirm(pending)).rejects.toThrow("INVALID_STATE");
}, 25000);

it("protects the seed at rest, rejects replay and allows only one concurrent login per step", async () => {
  const user = await register();
  const old = client(await user.login());
  const { secret } = await user.enable();
  expect(await old.state()).toBeNull();
  expect((await user.state())?.sessions).toHaveLength(1);
  const raw = await readFile(join(dir, user.code + ".sqlite"));
  expect(raw.includes(secret)).toBe(false);
  expect(JSON.stringify((await user.call("state")).body).includes(secret)).toBe(
    false,
  );
  expect(await user.login()).toEqual(denied);
  expect(await user.login({ otp: token(secret) })).toEqual(denied);
  expect(await user.login({ otp: token(secret, 2) })).toEqual(denied);
  now += period;
  const attempts = await Promise.all([
    user.login({ otp: token(secret) }),
    user.login({ otp: token(secret) }),
  ]);
  expect(attempts.filter((r) => r.body.ok)).toHaveLength(1);
  expect(attempts.filter((r) => !r.body.ok)).toEqual([denied]);
  const next = client(await user.login({ otp: token(secret, 1) }));
  now += 3 * period;
  const result = await user.call("disableTotp", {
    currentPassword: password,
    otp: token(secret, -1),
  });
  expect(result.body).toMatchObject({
    ok: true,
    workspace: { totpEnabled: false },
  });
  expect(await next.state()).toBeNull();
  expect((await user.state())?.sessions).toHaveLength(1);
}, 25000);

it("consumes a backup only with the correct password, disables MFA and leaves only the new login", async () => {
  const user = await register();
  const { recoveryCode } = await user.enable();
  expect(await user.login({ password: replacement, recoveryCode })).toEqual(
    denied,
  );
  expect(await user.login({ recoveryCode: "0".repeat(64) })).toEqual(denied);
  const next = client(await user.login({ recoveryCode }));
  expect(await user.state()).toBeNull();
  const w = await next.state();
  expect(w?.totpEnabled).toBe(false);
  expect(w?.sessions).toHaveLength(1);
  expect(w).not.toHaveProperty("recoveryExpires");
  expect(w).not.toHaveProperty("recoveryRevision");
  expect(await user.login({ recoveryCode })).toEqual(denied);
  const active = await next.issue();
  expect(await next.login({ recoveryCode: active })).toEqual(denied);
  expect(await next.state()).toHaveProperty("recoveryExpires");
}, 25000);

it("requires fresh OTP for recovery rotation and password change and preserves MFA through forgot-password recovery", async () => {
  const user = await register();
  const { secret } = await user.enable();
  await expect(user.call("revokeRecovery")).rejects.toThrow("INVALID_STATE");
  expect(
    await user.call("issueRecovery", { currentPassword: password }),
  ).toEqual(denied);
  const fields = { currentPassword: password, newPassword: replacement };
  expect(await user.call("changePassword", fields)).toEqual(denied);
  now += period;
  const recoveryCode = await user.issue({
    otp: token(secret),
    expectedRecovery: (await user.state())!.recoveryRevision,
  });
  expect(
    await user.call("changePassword", { ...fields, otp: token(secret) }),
  ).toEqual(denied);
  const recover = await execute(
    {
      action: "recover",
      name: user.actor.name,
      code: user.code,
      recoveryCode,
      newPassword: replacement,
    },
    "",
    dir,
  );
  expect(recover).toEqual({ body: { ok: true, workspace: null } });
  expect(await user.state()).toBeNull();
  expect(await user.login({ password: replacement })).toEqual(denied);
  now += period;
  const fresh = client(
    await user.login({ password: replacement, otp: token(secret) }),
  );
  expect((await fresh.state())?.totpEnabled).toBe(true);
  now += period;
  const changed = await fresh.call("changePassword", {
    currentPassword: replacement,
    newPassword: password,
    otp: token(secret),
  });
  expect(changed.cookie).toBe("");
  expect(await user.login()).toEqual(denied);
}, 25000);

it("fails closed with missing or changed encryption keys, mismatched workspace binding and modified ciphertext", async () => {
  const user = await register();
  const { secret, recoveryCode } = await user.enable();
  now += period;
  const key = process.env[env];
  vi.stubEnv(env, undefined);
  await expect(user.login({ recoveryCode })).rejects.toThrow("NOT_CONFIGURED");
  await expect(user.login({ otp: token(secret) })).rejects.toThrow(
    "NOT_CONFIGURED",
  );
  vi.stubEnv(env, randomBytes(32).toString("hex"));
  await expect(user.login({ recoveryCode })).rejects.toThrow("UNAVAILABLE");
  vi.stubEnv(env, key);
  await access(
    user.code,
    false,
    async (db) => {
      expect(() =>
        verifyTotp(db, "another", user.actor.id, "login", {
          otp: token(secret),
        }),
      ).toThrow("UNAVAILABLE");
      db.exec("UPDATE account_totp SET sealed='broken'");
    },
    dir,
  );
  await expect(user.login({ otp: token(secret) })).rejects.toThrow(
    "UNAVAILABLE",
  );
  expect((await user.state())?.totpEnabled).toBe(true);
}, 25000);

it("rolls back a valid OTP on stale rotation and preserves failed attempts until a fresh retry", async () => {
  const user = await register();
  const { secret } = await user.enable();
  const previous = (await user.state())!.recoveryRevision;
  now += period;
  const other = client(await user.login({ otp: token(secret) }));
  expect((await other.state())!.recoveryRevision).toBe(previous);
  now += period;
  await other.issue({ otp: token(secret), expectedRecovery: previous });
  const active = (await user.state())!;
  expect(active.recoveryRevision).not.toBe(previous);
  now += period;
  expect(
    await user.call("issueRecovery", {
      currentPassword: password,
      otp: "bad",
      expectedRecovery: previous,
    }),
  ).toEqual(denied);
  const otp = token(secret);
  await expect(user.issue({ otp, expectedRecovery: previous })).rejects.toThrow(
    "STALE_VERSION",
  );
  const unchanged = (await user.state())!;
  expect(unchanged.recoveryRevision).toBe(active.recoveryRevision);
  expect(unchanged.audit).toEqual(active.audit);
  await access(
    user.code,
    false,
    async (db) => {
      expect(db.prepare("SELECT failures FROM accounts").get()!.failures).toBe(
        1,
      );
    },
    dir,
  );
  await user.issue({ otp, expectedRecovery: active.recoveryRevision });
  const fresh = (await user.state())!;
  expect(fresh.recoveryRevision).not.toBe(active.recoveryRevision);
  expect(
    await other.call("issueRecovery", {
      currentPassword: password,
      otp,
      expectedRecovery: fresh.recoveryRevision,
    }),
  ).toEqual(denied);
}, 25000);

it("persists failures across setup and login and cannot reset them with password alone once enabled", async () => {
  const user = await register();
  const recoveryCode = await user.issue();
  const secret = await user.begin();
  for (let n = 0; n < 5; n++)
    expect(await user.call("confirmTotp", { otp: "bad" })).toEqual(denied);
  await expect(user.confirm(secret)).rejects.toThrow("RATE_LIMITED");
  now += 300001;
  await user.confirm(secret);
  for (let n = 0; n < 4; n++)
    expect(await user.login({ otp: "bad" })).toEqual(denied);
  await expect(user.begin()).rejects.toThrow("INVALID_STATE");
  expect(
    await user.call("issueRecovery", { currentPassword: password }),
  ).toEqual(denied);
  await expect(user.login({ recoveryCode })).rejects.toThrow("RATE_LIMITED");
  now += 300001;
  const other = client(await user.login({ otp: token(secret) }));
  const disabled = await user.call("disableTotp", {
    currentPassword: password,
    recoveryCode,
  });
  expect(disabled.body).toMatchObject({
    ok: true,
    workspace: { totpEnabled: false },
  });
  expect(await user.state()).not.toHaveProperty("recoveryExpires");
  expect(await other.state()).toBeNull();
}, 25000);

it("keeps active MFA after a role change and deletes the sealed credential on account removal", async () => {
  const owner = await register();
  const { body } = await owner.call("invite", { role: "viewer" });
  if (!body.ok) throw Error("Invite failed");
  const user = client(
    await execute(
      {
        action: "join",
        name: "Synthetic participant",
        invite: body.invite,
        password,
      },
      "",
      dir,
    ),
  );
  const { secret } = await user.enable();
  expect((await owner.state())?.totpEnabled).toBe(false);
  const id = user.actor.id;
  await owner.call("setRole", {
    ...memberGuard((await owner.state())!, id),
    role: "member",
  });
  expect(await user.state()).toBeNull();
  expect(await user.login()).toEqual(denied);
  now += period;
  const fresh = client(await user.login({ otp: token(secret) }));
  expect((await fresh.state())?.totpEnabled).toBe(true);
  await owner.call("remove", memberGuard((await owner.state())!, id));
  expect(await fresh.state()).toBeNull();
  await access(
    owner.code,
    false,
    async (db) => {
      expect(
        db.prepare("SELECT 1 FROM account_totp WHERE uid=?").get(id),
      ).toBeUndefined();
    },
    dir,
  );
}, 25000);
