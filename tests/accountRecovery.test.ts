import { memberGuard } from "./memberGuard";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { beforeEach, afterEach, it, expect } from "vitest";
import { execute } from "../server/service";
import { access } from "../server/storage";

const password = "Synthetic sample passphrase";
const newPassword = "Replacement sample passphrase";
let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "curnul-account-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function signIn(
  fields: Record<string, unknown> = {
    action: "register",
    name: "Demo owner",
    organization: "Sample",
  },
) {
  const { cookie, body } = await execute({ password, ...fields }, "", dir);
  if (!cookie || !body.ok || !body.workspace) throw Error("sign-in failed");
  const { code, actor, sessionTag } = body.workspace;
  const call = (action: string, fields: Record<string, unknown> = {}) =>
    execute({ action, actorId: actor.id, sessionTag, ...fields }, cookie, dir);
  const issue = async () => {
    const { body } = await call("issueRecovery", { currentPassword: password });
    if (!body.ok || !body.recoveryCode || !body.workspace)
      throw Error("issuance failed");
    expect(body.recoveryCode).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(body.workspace)).not.toContain(body.recoveryCode);
    return body.recoveryCode;
  };
  const state = async () => {
    const { body } = await call("state");
    if (!body.ok) throw Error("state failed");
    expect(body).not.toHaveProperty("recoveryCode");
    return body.workspace;
  };
  const recover = (
    recoveryCode: string,
    fields: Record<string, unknown> = {},
  ) =>
    execute(
      {
        action: "recover",
        name: actor.name,
        code,
        recoveryCode,
        newPassword,
        ...fields,
      },
      "",
      dir,
    );
  return { cookie, code, actor, issue, call, state, recover };
}

it("rotates once-only codes, stores a domain-specific digest and lazily supports older databases", async () => {
  const user = await signIn();
  expect(await user.state()).not.toHaveProperty("recoveryExpires");
  await user.call("revokeRecovery");
  await access(
    user.code,
    false,
    async (db) => {
      expect(
        db
          .prepare(
            "SELECT name FROM sqlite_schema WHERE name='account_recovery'",
          )
          .get(),
      ).toBeUndefined();
    },
    dir,
  );
  const before = Date.now(),
    old = await user.issue(),
    current = await user.issue();
  expect(old).not.toEqual(current);
  const expiry = (await user.state())?.recoveryExpires;
  const lifetime = 30 * 86400000;
  expect(expiry).toBeGreaterThanOrEqual(before + lifetime);
  expect(expiry).toBeLessThanOrEqual(Date.now() + lifetime);
  await access(
    user.code,
    false,
    async (db) => {
      const rows = db.prepare("SELECT * FROM account_recovery").all();
      expect(rows).toEqual([
        {
          uid: user.actor.id,
          expiry,
          digest: expect.stringMatching(/^[a-f0-9]{64}$/),
        },
      ]);
      expect(rows[0].digest).not.toEqual(
        createHash("sha256").update(current).digest("hex"),
      );
    },
    dir,
  );
  const bytes = await readFile(join(dir, user.code + ".sqlite"));
  for (const secret of [old, current, password])
    expect(bytes.includes(secret)).toBe(false);
  await expect(user.recover(old)).rejects.toThrow("INVALID_RECOVERY");
  for (let i = 0; i < 2; i++) await user.call("revokeRecovery");
  await expect(user.recover(current)).rejects.toThrow("INVALID_RECOVERY");
  expect(await user.state()).not.toHaveProperty("recoveryExpires");
}, 20000);

it("allows one concurrent redemption, evicts all sessions, resets throttling and requires a fresh login", async () => {
  const user = await signIn();
  const login = { action: "login", code: user.code, name: user.actor.name };
  const second = await signIn(login);
  const token = await user.issue();
  await access(
    user.code,
    false,
    async (db) => {
      db.prepare("UPDATE accounts SET failures=4,blockedUntil=?").run(
        Date.now() + 300000,
      );
    },
    dir,
  );
  const attempts = await Promise.allSettled([
    user.recover(token),
    second.recover(token),
  ]);
  expect(attempts.filter((a) => a.status === "fulfilled")).toEqual([
    { status: "fulfilled", value: { body: { ok: true, workspace: null } } },
  ]);
  expect(attempts.filter((a) => a.status === "rejected")).toEqual([
    {
      status: "rejected",
      reason: expect.objectContaining({ message: "INVALID_RECOVERY" }),
    },
  ]);
  expect(await user.state()).toBeNull();
  expect(await second.state()).toBeNull();
  await access(
    user.code,
    false,
    async (db) => {
      expect(
        db.prepare("SELECT failures,blockedUntil FROM accounts").get(),
      ).toEqual({ failures: 0, blockedUntil: 0 });
      expect(db.prepare("SELECT * FROM account_recovery").all()).toEqual([]);
      expect(db.prepare("SELECT * FROM sessions").all()).toEqual([]);
    },
    dir,
  );
  expect((await execute({ ...login, password }, "", dir)).body).toEqual({
    ok: false,
    error: "INVALID_LOGIN",
  });
  const fresh = await signIn({ ...login, password: newPassword });
  const state = await fresh.state();
  expect(state).not.toHaveProperty("recoveryExpires");
  expect(state?.audit.filter((row) => row.action === "recover")).toHaveLength(
    1,
  );
  for (const secret of [token, password, newPassword])
    expect(JSON.stringify(state)).not.toContain(secret);
}, 20000);

it("rejects unknown, malformed and expired requests identically without penalizing login or consuming on rollback", async () => {
  const user = await signIn();
  await expect(user.recover("0".repeat(64))).rejects.toThrow(
    "INVALID_RECOVERY",
  );
  const token = await user.issue();
  for (const fields of [
    { code: "0".repeat(20) },
    { code: "bad" },
    { name: "another user" },
    { name: null },
    { recoveryCode: "" },
    { recoveryCode: "1".repeat(64) },
  ]) {
    await expect(user.recover(token, fields)).rejects.toThrow(
      "INVALID_RECOVERY",
    );
  }
  await expect(user.recover(token, { newPassword: "short" })).rejects.toThrow(
    "INVALID_INPUT",
  );
  await access(
    user.code,
    false,
    async (db) => {
      expect(
        db.prepare("SELECT failures,blockedUntil FROM accounts").get(),
      ).toEqual({ failures: 0, blockedUntil: 0 });
      db.exec(
        "CREATE TRIGGER stop BEFORE UPDATE ON accounts BEGIN SELECT RAISE(ABORT,'stop'); END;",
      );
    },
    dir,
  );
  await expect(user.recover(token)).rejects.toThrow("stop");
  expect(await user.state()).toHaveProperty("recoveryExpires");
  await access(
    user.code,
    false,
    async (db) => {
      db.exec("DROP TRIGGER stop; UPDATE account_recovery SET expiry=0");
    },
    dir,
  );
  await expect(user.recover(token)).rejects.toThrow("INVALID_RECOVERY");
  expect(await user.state()).not.toHaveProperty("recoveryExpires");
}, 20000);

it("requires current credentials under the shared throttle and invalidates on password replacement", async () => {
  const user = await signIn();
  await expect(
    user.call("issueRecovery", { sessionTag: "", currentPassword: password }),
  ).rejects.toThrow("UNAUTHORIZED");
  const token = await user.issue();
  await access(
    user.code,
    false,
    async (db) => db.exec("UPDATE accounts SET failures=4"),
    dir,
  );
  expect(
    (await user.call("issueRecovery", { currentPassword: "incorrect sample" }))
      .body,
  ).toEqual({ ok: false, error: "INVALID_LOGIN" });
  await expect(user.issue()).rejects.toThrow("RATE_LIMITED");
  await expect(
    user.call("changePassword", { currentPassword: password, newPassword }),
  ).rejects.toThrow("RATE_LIMITED");
  await access(
    user.code,
    false,
    async (db) => db.exec("UPDATE accounts SET blockedUntil=0"),
    dir,
  );
  expect(await user.state()).toHaveProperty("recoveryExpires");
  await user.call("changePassword", { currentPassword: password, newPassword });
  await expect(user.recover(token)).rejects.toThrow("INVALID_RECOVERY");
}, 20000);

it("keeps expiry private across roles and invalidates a code on every account role change and removal", async () => {
  const owner = await signIn();
  const { body } = await owner.call("invite", { role: "viewer" });
  if (!body.ok) throw Error();
  let client = await signIn({
    action: "join",
    invite: body.invite,
    name: "Demo participant",
  });
  for (const role of ["member", "reviewer", "remove"]) {
    const token = await client.issue();
    expect(await client.state()).toHaveProperty("recoveryExpires");
    expect(await owner.state()).not.toHaveProperty("recoveryExpires");
    await expect(owner.recover(token)).rejects.toThrow("INVALID_RECOVERY");
    const id = client.actor.id;
    const guard = memberGuard((await owner.state())!, id);
    if (role === "remove") await owner.call("remove", guard);
    else await owner.call("setRole", { ...guard, role });
    await expect(client.recover(token)).rejects.toThrow("INVALID_RECOVERY");
    await access(
      owner.code,
      false,
      async (db) => {
        expect(
          db.prepare("SELECT uid FROM account_recovery WHERE uid=?").get(id),
        ).toBeUndefined();
      },
      dir,
    );
    if (role !== "remove")
      client = await signIn({
        action: "login",
        name: client.actor.name,
        code: owner.code,
      });
  }
}, 25000);

it("rejects both reused secrets without spending the recovery code or changing sessions", async () => {
  const user = await signIn();
  const token = await user.issue();
  const expiry = (await user.state())?.recoveryExpires;
  for (const reused of [password, token, "  " + token.toUpperCase() + "  "]) {
    await expect(user.recover(token, { newPassword: reused })).rejects.toThrow(
      "INVALID_RECOVERY",
    );
    expect((await user.state())?.recoveryExpires).toBe(expiry);
  }
  const state = await user.state();
  expect(state?.audit.some((event) => event.action === "recover")).toBe(false);
  expect(await user.recover(token)).toEqual({
    body: { ok: true, workspace: null },
  });
  await expect(user.recover(token)).rejects.toThrow("INVALID_RECOVERY");
}, 20000);

it("checks the active code only after password authentication and keeps it usable if refused", async () => {
  const user = await signIn();
  const token = await user.issue();
  const change = (currentPassword: string, newPassword: string) =>
    user.call("changePassword", { currentPassword, newPassword });
  expect((await change("wrong fictional passphrase", token)).body).toEqual({
    ok: false,
    error: "INVALID_LOGIN",
  });
  for (const reused of [token, "  " + token.toUpperCase() + "  "]) {
    await expect(change(password, reused)).rejects.toThrow("INVALID_INPUT");
  }
  expect(await user.state()).toHaveProperty("recoveryExpires");
  expect(await user.recover(token)).toEqual({
    body: { ok: true, workspace: null },
  });
}, 20000);
