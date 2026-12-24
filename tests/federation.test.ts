import { memberGuard } from "./memberGuard";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { organization } from "../server/organization";
import handler from "../api/workspace";
import * as service from "../server/service";
import { execute, federatedLogin } from "../server/service";
import { access } from "../server/storage";
import { issueRecovery } from "../server/accountRecovery";
import type { WorkspaceData } from "../shared/session";

const env = "CURNUL_OIDC_CONFIG";
const issuer = "https://issuer.example.invalid";
const clientId = "synthetic-client";
const password = randomUUID();
const first = {
  sub: "synthetic-external-subject-a",
  name: "Example Participant",
  role: "member",
};
const second = {
  sub: "synthetic-external-subject-b",
  name: "Example Observer",
  role: "viewer",
};
let dir: string, workspace: string, ownerSid: string, admin: WorkspaceData;
function config(fields: object = {}) {
  vi.stubEnv(
    env,
    JSON.stringify({
      workspace,
      issuer,
      clientId,
      appOrigin: "https://demo.example.invalid",
      authorize: issuer + "/authorize",
      token: issuer + "/token",
      jwks: issuer + "/keys",
      clientSecret: randomBytes(24).toString("hex"),
      flowKey: randomBytes(32).toString("hex"),
      staff: [first, second],
      ...fields,
    }),
  );
}
const login = (sub = first.sub) => federatedLogin(issuer, clientId, sub, dir);
async function state(sid: string) {
  const { body } = await execute({ action: "state" }, sid, dir);
  if (!body.ok) throw Error("request failed");
  return body.workspace;
}
async function active(sid: string) {
  const w = await state(sid);
  if (!w) throw Error("session expired");
  return w;
}
function request(
  sid: string,
  w: WorkspaceData,
  action: string,
  args: object = {},
) {
  return execute(
    { action, actorId: w.actor.id, sessionTag: w.sessionTag, ...args },
    sid,
    dir,
  );
}
const manage = (action: string, args: object) =>
  request(ownerSid, admin, action, args);
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "curnul-staff-"));
  const { body, cookie } = await execute(
    {
      action: "register",
      name: "Example Owner",
      organization: "Synthetic workspace",
      password,
    },
    "",
    dir,
  );
  if (!cookie || !body.ok || !body.workspace) throw Error("setup");
  ownerSid = cookie;
  admin = body.workspace;
  workspace = admin.code;
  config();
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true });
});

it("provisions one dedicated identity on concurrent callbacks, exposes no provider identifiers and keeps the roster owner-only", async () => {
  expect(admin.federatedIds).toEqual([]);
  const [sid, other] = await Promise.all([login(), login()]);
  const w = await active(sid);
  expect(w.actor).toMatchObject({ name: first.name, role: "member" });
  expect(w.federated).toBe(true);
  expect(w).not.toHaveProperty("federatedIds");
  expect(w.sessions).toHaveLength(2);
  expect((await active(other)).actor.id).toBe(w.actor.id);
  const viewer = await active(await login(second.sub));
  expect(viewer.actor.role).toBe("viewer");
  expect(viewer.federated).toBe(true);
  expect(viewer).not.toHaveProperty("federatedIds");
  const owner = await active(ownerSid);
  expect(owner.federatedIds).toEqual([w.actor.id, viewer.actor.id]);
  expect(owner).not.toHaveProperty("federated");
  expect(owner.audit.filter((e) => e.action === "federatedLogin")).toHaveLength(
    3,
  );
  expect(JSON.stringify(owner.audit)).not.toContain(first.name);
  const bytes = await readFile(join(dir, workspace + ".sqlite"));
  for (const value of [first.sub, second.sub, issuer, clientId, sid]) {
    expect(bytes.includes(value)).toBe(false);
    expect(JSON.stringify(owner).includes(value)).toBe(false);
  }
  await access(
    workspace,
    false,
    async (db) => {
      const bindings = db
        .prepare("SELECT binding FROM federated_accounts")
        .all();
      expect(bindings).toHaveLength(2);
      for (const row of bindings) expect(row.binding).toMatch(/^[a-f0-9]{64}$/);
    },
    dir,
  );
  await request(sid, w, "revokeOthers");
  expect(await state(other)).toBeNull();
  await request(sid, w, "logout");
  expect(await state(sid)).toBeNull();
}, 15000);

it("rejects unpinned claims, sensitive aliases, owner mappings and local alias collisions without linking or logging a rejected attempt", async () => {
  await expect(
    federatedLogin(issuer + "/", clientId, first.sub, dir),
  ).rejects.toThrow("FORBIDDEN");
  await expect(
    federatedLogin(issuer, "another", first.sub, dir),
  ).rejects.toThrow("FORBIDDEN");
  await expect(login("unlisted")).rejects.toThrow("FORBIDDEN");
  await expect(
    execute(
      { action: "federatedLogin", issuer, clientId, sub: first.sub },
      "",
      dir,
    ),
  ).rejects.toThrow("UNAUTHORIZED");
  await expect(
    manage("federatedLogin", { issuer, clientId, sub: first.sub }),
  ).rejects.toThrow("INVALID_INPUT");
  for (const change of [
    { role: "owner" },
    { role: "reviewer" },
    { name: "CCCD 012345678901" },
  ]) {
    config({ staff: [{ ...first, ...change }] });
    await expect(login()).rejects.toThrow("FORBIDDEN");
  }
  config({ staff: [{ ...first, name: admin.actor.name.toUpperCase() }] });
  await expect(login()).rejects.toThrow("NAME_TAKEN");
  const owner = await active(ownerSid);
  expect(owner.members).toEqual([owner.actor]);
  expect(owner.audit).toEqual(admin.audit);
  expect(owner.federatedIds).toEqual([]);
  config({ workspace: "f".repeat(20) });
  await expect(login()).rejects.toThrow("FORBIDDEN");
}, 15000);

it("rechecks the pinned workspace, issuer, client and subject on reads and writes while leaving local owners accessible", async () => {
  const sid = await login(),
    w = await active(sid);
  const changed = "https://replacement.example.invalid";
  for (const setting of [
    { workspace: "e".repeat(20) },
    { clientId: "replacement" },
    {
      issuer: changed,
      authorize: changed + "/authorize",
      token: changed + "/token",
      jwks: changed + "/keys",
    },
    { staff: [second] },
    undefined,
  ]) {
    if (setting) config(setting);
    else vi.stubEnv(env, undefined);
    expect(await state(sid)).toBeNull();
    await expect(
      request(sid, w, "create", {
        title: "Demo",
        source: "Sample",
        role: "test",
        evidence: "Example",
      }),
    ).rejects.toThrow("UNAUTHORIZED");
    expect((await active(ownerSid)).actor.id).toBe(admin.actor.id);
    config();
  }
  config({ staff: [{ ...first, sub: "replacement" }] });
  await expect(login("replacement")).rejects.toThrow("NAME_TAKEN");
  expect(await state(sid)).toBeNull();
}, 15000);

it("keeps the local role on sign-in, revokes sessions on role changes and never resurrects a removed account", async () => {
  const sid = await login(),
    w = await active(sid);
  const id = w.actor.id;
  config({
    staff: [{ ...first, role: "viewer", name: "Updated display name" }],
  });
  expect((await active(await login())).actor).toEqual(w.actor);
  await manage("setRole", {
    ...memberGuard(await active(ownerSid), id),
    role: "reviewer",
  });
  expect(await state(sid)).toBeNull();
  const promoted = await login();
  expect((await active(promoted)).actor).toMatchObject({
    id,
    role: "reviewer",
  });
  await manage("setRole", {
    ...memberGuard(await active(ownerSid), id),
    role: "viewer",
  });
  expect(await state(promoted)).toBeNull();
  const downgraded = await login();
  expect((await active(downgraded)).actor.role).toBe("viewer");
  await manage("remove", memberGuard(await active(ownerSid), id));
  expect(await state(downgraded)).toBeNull();
  config();
  await expect(login()).rejects.toThrow("FORBIDDEN");
  expect((await active(ownerSid)).federatedIds).toEqual([]);
  await access(
    workspace,
    false,
    async (db) => {
      expect(
        db
          .prepare("SELECT count(*) AS n FROM federated_accounts WHERE uid=?")
          .get(id)?.n,
      ).toBe(1);
      expect(db.prepare("SELECT enabled,salt,secret FROM accounts WHERE id=?").get(id))
        .toMatchObject({enabled:0,salt:"",secret:""});
      expect(db.prepare("SELECT uid FROM retired_accounts WHERE uid=?").get(id)?.uid).toBe(id);
    },
    dir,
  );
}, 15000);

it("blocks local credential paths even if an old password and recovery code are present", async () => {
  const sid = await login(),
    w = await active(sid);
  const recoveryCode = await access(
    workspace,
    false,
    async (db) => {
      db.prepare(
        "UPDATE accounts SET (salt,secret)=(SELECT salt,secret FROM accounts WHERE role='owner') WHERE id=?",
      ).run(w.actor.id);
      return issueRecovery(db, w.actor.id);
    },
    dir,
  );
  const federated = await active(sid);
  expect(federated).not.toHaveProperty("recoveryExpires");
  expect(federated).not.toHaveProperty("recoveryRevision");
  const identity = { code: workspace, name: w.actor.name };
  const local = await execute(
    { action: "login", ...identity, password },
    "",
    dir,
  );
  expect(local.body).toEqual({ ok: false, error: "INVALID_LOGIN" });
  await expect(
    execute(
      {
        action: "recover",
        ...identity,
        recoveryCode,
        newPassword: randomUUID(),
      },
      "",
      dir,
    ),
  ).rejects.toThrow("INVALID_RECOVERY");
  for (const action of [
    "changePassword",
    "issueRecovery",
    "revokeRecovery",
    "beginTotp",
    "confirmTotp",
    "disableTotp",
  ]) {
    await expect(
      request(sid, w, action, {
        currentPassword: password,
        newPassword: randomUUID(),
      }),
    ).rejects.toThrow("FORBIDDEN");
  }
  expect((await active(sid)).actor).toEqual(w.actor);
}, 15000);

it("enforces account capacity for first sign-in only", async () => {
  const sid = await login();
  await access(
    workspace,
    false,
    async (db) => {
      const insert = db.prepare(
        "INSERT INTO accounts(id,name,normalized,role,salt,secret) VALUES(?,?,?,'viewer','a','b')",
      );
      for (let i = 0; i < 48; i++)
        insert.run("id" + i, "Sample " + i, "sample " + i);
    },
    dir,
  );
  await expect(login(second.sub)).rejects.toThrow("CAPACITY");
  expect((await active(await login())).actor.id).toBe(
    (await active(sid)).actor.id,
  );
}, 15000);

it("rejects malformed configuration, duplicate identities and unsupported staff roles before provisioning", async () => {
  for (const raw of [undefined, "", "{", "null", "[]", "{}".padStart(16385)]) {
    vi.stubEnv(env, raw);
    expect(organization() === undefined).toBe(true);
    await expect(login()).rejects.toThrow("FORBIDDEN");
  }
  const shared = randomBytes(32).toString("hex");
  for (const fields of [
    { workspace: "abc" },
    { clientId: "client id" },
    { clientSecret: "short" },
    { flowKey: "x".repeat(64) },
    { clientSecret: shared, flowKey: shared },
    { staff: null },
    { staff: [] },
    {
      staff: Array.from({ length: 50 }, (_, i) => ({
        sub: "sub" + i,
        name: "Alias " + i,
        role: "member",
      })),
    },
    { staff: [first, { ...second, sub: first.sub }] },
    { staff: [first, { ...second, name: first.name.toUpperCase() }] },
    ...[
      { role: "owner" },
      { role: "reviewer" },
      { role: "administrator" },
      { role: null },
      { sub: "bad subject" },
      { sub: "" },
      { name: " hidden " },
      { name: "A\u200bB" },
      { name: "0901 234 567" },
    ].map((change) => ({ staff: [{ ...first, ...change }] })),
  ]) {
    config(fields);
    expect(organization() === undefined).toBe(true);
    await expect(login()).rejects.toThrow("FORBIDDEN");
  }
  expect((await active(ownerSid)).members).toEqual([admin.actor]);
}, 15000);

it("pins the issuer origin and secure protocol for every provider endpoint and permits HTTP only for local loopback tests", () => {
  const endpoints = (base: string) => ({
    issuer: base,
    authorize: base + "/authorize",
    token: base + "/token",
    jwks: base + "/keys",
  });
  for (const fields of [
    { appOrigin: issuer },
    { appOrigin: "https://demo.example.invalid/path" },
    { issuer: "not a URL" },
    {
      appOrigin: "http://demo.example.invalid",
      ...endpoints("http://issuer.example.invalid"),
    },
    {
      appOrigin: "ftp://demo.example.invalid",
      ...endpoints("ftp://issuer.example.invalid"),
    },
    { appOrigin: "http://127.0.0.1:4100" },
    { authorize: "https://other.example.invalid/authorize" },
    { jwks: issuer + ":444/keys" },
    { token: "https://user:pw@issuer.example.invalid/token" },
    { token: issuer + "/token?sample=1" },
    { jwks: issuer + "/keys#fragment" },
    { authorize: issuer + "/old/../authorize" },
    { authorize: "/authorize" },
    { token: null },
    { jwks: "file:///fixture" },
  ]) {
    config(fields);
    expect(organization() === undefined).toBe(true);
  }
  vi.stubEnv("VERCEL", undefined);
  config({
    appOrigin: "http://127.0.0.1:4100",
    ...endpoints("http://127.0.0.1:4200"),
  });
  expect(organization() === undefined).toBe(true);
  config({
    appOrigin: "http://127.0.0.1:4100",
    ...endpoints("http://127.0.0.2:4200"),
  });
  expect(organization()?.workspace).toBe(workspace);
  vi.stubEnv("VERCEL", "1");
  expect(organization() === undefined).toBe(true);
});

it("logs out a suspended session without letting a stale tab revoke a newer login", async () => {
  const firstSid = await login(),
    firstState = await active(firstSid);
  const secondSid = await login(),
    secondState = await active(secondSid);
  vi.stubEnv(env, undefined);
  expect(await state(firstSid)).toBeNull();
  await expect(request(secondSid, firstState, "logout")).rejects.toThrow(
    "UNAUTHORIZED",
  );
  await expect(request(ownerSid, firstState, "logout")).rejects.toThrow(
    "UNAUTHORIZED",
  );
  expect(await request(firstSid, firstState, "logout")).toEqual({
    body: { ok: true, workspace: null },
    cookie: "",
  });
  expect(await request(firstSid, firstState, "logout")).not.toHaveProperty(
    "cookie",
  );
  config();
  expect(await state(firstSid)).toBeNull();
  const survivor = await active(secondSid);
  expect(survivor.sessionTag).toBe(secondState.sessionTag);
  expect(survivor.sessions).toHaveLength(1);
  expect((await active(ownerSid)).actor.id).toBe(admin.actor.id);
}, 15000);

it("budgets existing staff sessions separately from new identities and emergency revocation", async () => {
  const sid = await login();
  const member = await active(sid);
  expect(member.storage).toBeUndefined();
  expect(admin.storage).toMatchObject({
    ordinaryLimit: 3584 * 1024,
    sessionLimit: 3840 * 1024,
    limit: 4096 * 1024,
  });
  const pad = async (kib: number) =>
    access(
      workspace,
      false,
      async (db) => {
        db.exec("CREATE TABLE IF NOT EXISTS padding(bytes BLOB)");
        const bytes =
          Number(db.prepare("PRAGMA page_size").get()!.page_size) *
          Number(db.prepare("PRAGMA page_count").get()!.page_count);
        db.prepare("INSERT INTO padding VALUES(zeroblob(?))").run(
          kib * 1024 - bytes,
        );
      },
      dir,
      true,
    );
  await pad(3660);
  const snapshot = await active(ownerSid);
  expect(snapshot.storage!.bytes).toBeGreaterThan(
    snapshot.storage!.ordinaryLimit,
  );
  const local = () =>
    execute(
      { action: "login", name: admin.actor.name, password, code: workspace },
      "",
      dir,
    );
  expect((await local()).body.ok).toBe(true);
  expect((await active(await login())).actor.id).toBe(member.actor.id);
  await expect(login(second.sub)).rejects.toThrow("CAPACITY");
  await expect(
    manage("setRole", {
      ...memberGuard(await active(ownerSid), member.actor.id),
      role: "reviewer",
    }),
  ).rejects.toThrow("CAPACITY");
  expect((await active(sid)).actor.role).toBe("member");
  await pad(3920);
  const before = await active(ownerSid);
  await expect(login()).rejects.toThrow("CAPACITY");
  await expect(local()).rejects.toThrow("CAPACITY");
  expect((await active(ownerSid)).sessions).toEqual(before.sessions);
  expect((await active(sid)).sessions).toHaveLength(2);
  await manage("revokeOthers", {});
  await manage("setRole", {
    ...memberGuard(await active(ownerSid), member.actor.id),
    role: "viewer",
  });
  const after = await active(ownerSid);
  expect(after.sessions).toHaveLength(1);
  expect(after.members.find((m) => m.id === member.actor.id)?.role).toBe(
    "viewer",
  );
  expect(await state(sid)).toBeNull();
  await manage("revokeOthers", {});
  await manage("revokeInvites", {});
  expect((await active(ownerSid)).audit).toEqual(after.audit);
  await manage("remove", memberGuard(await active(ownerSid), member.actor.id));
  expect((await active(ownerSid)).members.some(m=>m.id===member.actor.id)).toBe(false);
  await expect(login()).rejects.toThrow("FORBIDDEN");
}, 30000);

const designated = { ...first, pilotApprover: true };
const alternate = { ...second, role: "member", pilotApprover: true };
const orgPolicy = {
  pilotReview: "organization",
  staff: [designated, alternate],
};
const lockPilot = (revision: number, locked = true) =>
  manage("setPilot", { revision, locked, requireReview: false });
const pilotCommand = (decision: string, revision: number) =>
  manage("pilotDecision", { decision, revision });

async function promoteStaff(sub: string) {
  const initial = await active(await login(sub));
  await manage("setRole", {
    ...memberGuard(await active(ownerSid), initial.actor.id),
    role: "reviewer",
  });
  return login(sub);
}

async function localReviewer() {
  const { body } = await manage("invite", { role: "reviewer" });
  if (!body.ok || !body.invite) throw Error("Missing invitation");
  const joined = await execute(
    {
      action: "join",
      name: "Local Reviewer",
      invite: body.invite,
      password: randomUUID(),
    },
    "",
    dir,
  );
  if (!joined.cookie || !joined.body.ok) throw Error("Join failed");
  return joined.cookie;
}

it("accepts only the organization policy and boolean approver flags on eligible identities", () => {
  for (const pilotReview of [true, false, null, "local", "Organization", 1]) {
    config({ pilotReview });
    expect(organization()).toBeUndefined();
  }
  for (const pilotApprover of [1, "true", null, {}]) {
    config({ ...orgPolicy, staff: [{ ...first, pilotApprover }] });
    expect(organization()).toBeUndefined();
  }
  config({ ...orgPolicy, staff: [{ ...second, pilotApprover: true }] });
  expect(organization()).toBeUndefined();
  config({
    ...orgPolicy,
    staff: [designated, { ...alternate, pilotApprover: false }],
  });
  expect(organization()?.pilotReview).toBe("organization");
});

it.each(["remove", "setRole"])(
  "rejects stale %s after an equal-size organization approver swap",
  async (action) => {
    config(orgPolicy);
    // Keep provider keys fixed so a rotated key cannot explain the rejection.
    const original = JSON.parse(process.env[env]!);
    const staff = (...staff: object[]) =>
      vi.stubEnv(env, JSON.stringify({ ...original, staff }));
    const alice = await promoteStaff(designated.sub);
    const bob = await promoteStaff(alternate.sub);
    const id = (await active(alice)).actor.id;
    const other = (await active(bob)).actor.id;
    await lockPilot(0);
    await pilotCommand("request", 1);
    const both = await active(ownerSid);
    expect(both.pilotReview?.eligible).toBe(2);
    staff(alternate, designated);
    expect((await active(ownerSid)).memberAccess).toEqual(both.memberAccess);

    staff(first, alternate);
    const before = await active(ownerSid);
    expect(before.pilotReview).toEqual({
      organization: true,
      eligible: 1,
      pendingUntil: expect.any(Number),
    });
    expect((await active(alice)).pilotReview).toBeUndefined();
    expect((await active(bob)).pilotReview).toEqual(before.pilotReview);
    const fields = action === "setRole" ? { role: "member" } : {};
    const old = { ...memberGuard(before, id), ...fields };
    staff(designated, { ...alternate, pilotApprover: false });
    const fresh = await active(ownerSid);
    expect((await active(alice)).pilotReview).toEqual(before.pilotReview);
    expect((await active(bob)).pilotReview).toBeUndefined();
    expect(fresh.pilotCandidates).toBe(1);
    expect({ ...fresh, memberAccess: undefined }).toEqual({
      ...before,
      memberAccess: undefined,
    });
    for (const uid of [id, other]) {
      expect(fresh.memberAccess![uid]).toMatch(/^[a-f0-9]{64}$/);
      expect(fresh.memberAccess![uid]).not.toBe(before.memberAccess![uid]);
    }
    for (const value of [
      first.sub,
      second.sub,
      original.flowKey,
      "pilotApprover",
      "roster",
    ])
      expect(JSON.stringify(fresh)).not.toContain(value);

    // Route the actual handler through the fixture's temporary workspace.
    const run = service.execute;
    const local = vi
      .spyOn(service, "execute")
      .mockImplementation((input, cookie) => run(input, cookie, dir));
    const response = { setHeader: vi.fn(), end: vi.fn(), statusCode: 0 };
    try {
      await handler(
        {
          method: "POST",
          socket: { encrypted: true },
          headers: {
            origin: "https://demo.example.invalid",
            host: "demo.example.invalid",
            "content-type": "application/json",
            cookie: "__Host-curnul=" + ownerSid,
          },
          body: {
            action,
            actorId: admin.actor.id,
            sessionTag: admin.sessionTag,
            ...old,
          },
        } as never,
        response as never,
      );
    } finally {
      local.mockRestore();
    }
    expect(response.statusCode).toBe(409);
    expect(JSON.parse(response.end.mock.calls[0][0])).toEqual({
      ok: false,
      error: "STALE_VERSION",
    });
    expect(await active(ownerSid)).toEqual(fresh);
    await manage(action, { ...memberGuard(fresh, id), ...fields });
    const result = await active(ownerSid);
    expect(result.pilot).toEqual({ locked: true, revision: 3 });
    expect(result.pilotReview).toEqual({
      organization: true,
      eligible: 0,
      pendingUntil: null,
    });
  },
  15000,
);

it("requires a designated, promoted binding and freezes only current organization approvers", async () => {
  const local = await localReviewer();
  config({
    ...orgPolicy,
    staff: [designated, { ...alternate, pilotApprover: false }],
  });
  const ordinary = await promoteStaff(alternate.sub);
  await login(designated.sub);
  expect(await active(ownerSid)).toMatchObject({
    pilotOrganization: true,
    pilotCandidates: 0,
  });
  const selected = await promoteStaff(designated.sub);
  expect((await active(ownerSid)).pilotCandidates).toBe(1);
  await lockPilot(0);
  await pilotCommand("request", 1);
  const pending = {
    organization: true,
    eligible: 1,
    pendingUntil: expect.any(Number),
  };
  expect((await active(ownerSid)).pilotReview).toEqual(pending);
  const authorized = await active(selected);
  expect(authorized.pilotReview).toEqual(pending);
  expect(authorized.pilotOrganization).toBeUndefined();
  expect(authorized.pilotCandidates).toBeUndefined();
  config(orgPolicy);
  for (const sid of [local, ordinary]) {
    const reviewer = await active(sid);
    expect(reviewer.pilotReview).toBeUndefined();
    expect(reviewer.pilotCandidates).toBeUndefined();
    await expect(
      request(sid, reviewer, "pilotDecision", {
        decision: "approve",
        revision: 2,
      }),
    ).rejects.toThrow("FORBIDDEN");
  }
  await expect(lockPilot(2, false)).rejects.toThrow("FORBIDDEN");
  await expect(pilotCommand("replace", 2)).rejects.toThrow("INVALID_STATE");
  await request(selected, authorized, "pilotDecision", {
    decision: "approve",
    revision: 2,
  });
  const reopened = await active(ownerSid);
  expect(reopened.pilot).toEqual({ locked: false, revision: 3 });
  expect(reopened.pilotReview).toBeUndefined();
  expect(reopened.pilotOrganization).toBe(true);
  expect(reopened.pilotCandidates).toBe(2);
  for (const value of [issuer, clientId, designated.sub, alternate.sub])
    expect(JSON.stringify(reopened)).not.toContain(value);
}, 15000);

it("cannot downgrade an organization lock on configuration loss, switch, or designation withdrawal", async () => {
  config(orgPolicy);
  const local = await localReviewer();
  const selected = await promoteStaff(first.sub);
  await lockPilot(0);
  await pilotCommand("request", 1);
  const ticket = await active(selected);
  for (const override of [
    null,
    { ...orgPolicy, workspace: "f".repeat(20) },
    { ...orgPolicy, clientId: "different-client" },
    { ...orgPolicy, pilotReview: undefined },
    { ...orgPolicy, staff: [first, alternate] },
  ]) {
    if (override) config(override);
    else vi.stubEnv(env, undefined);
    const current = await active(ownerSid);
    expect(current.pilot).toEqual({ locked: true, revision: 2 });
    expect(current.pilotOrganization).toBe(true);
    expect(current.pilotCandidates).toBe(0);
    expect(current.pilotReview).toMatchObject({
      organization: true,
      eligible: 0,
    });
    await expect(lockPilot(2, false)).rejects.toThrow("FORBIDDEN");
    await expect(pilotCommand("replace", 2)).rejects.toThrow("INVALID_STATE");
    await expect(
      request(selected, ticket, "pilotDecision", {
        decision: "approve",
        revision: 2,
      }),
    ).rejects.toThrow(/UNAUTHORIZED|FORBIDDEN/);
  }
  config({ ...orgPolicy, staff: [first, alternate] });
  const replacement = await promoteStaff(alternate.sub);
  expect((await active(ownerSid)).pilotCandidates).toBe(1);
  await pilotCommand("replace", 2);
  expect((await active(ownerSid)).pilotReview).toEqual({
    organization: true,
    eligible: 1,
    pendingUntil: null,
  });
  expect((await active(local)).pilotReview).toBeUndefined();
  await pilotCommand("request", 3);
  await request(replacement, await active(replacement), "pilotDecision", {
    decision: "approve",
    revision: 4,
  });
  expect((await active(ownerSid)).pilot).toEqual({
    locked: false,
    revision: 5,
  });
}, 15000);

it.each([false, true])(
  "requires an explicit organization upgrade over a legacy lock (guarded %s)",
  async (guarded) => {
    const previous = guarded ? await localReviewer() : null;
    config({ ...orgPolicy, workspace: "f".repeat(20) });
    await lockPilot(0);
    if (previous) await pilotCommand("request", 1);
    const revision = previous ? 2 : 1;
    config(orgPolicy);
    const upgrade = await active(ownerSid);
    expect(upgrade.pilotUpgrade).toBe(true);
    expect(upgrade.pilotOrganization).toBe(true);
    expect(upgrade.pilotReview).toBeUndefined();
    await expect(lockPilot(revision, false)).rejects.toThrow("FORBIDDEN");
    if (previous) {
      const old = await active(previous);
      expect(old.pilotReview).toBeUndefined();
      await expect(
        request(previous, old, "pilotDecision", {
          decision: "approve",
          revision,
        }),
      ).rejects.toThrow("FORBIDDEN");
    }
    await lockPilot(revision);
    const guardedState = await active(ownerSid);
    expect(guardedState.pilotUpgrade).toBeUndefined();
    expect(guardedState.pilot).toEqual({
      locked: true,
      revision: revision + 1,
    });
    expect(guardedState.pilotReview).toEqual({
      organization: true,
      eligible: 0,
      pendingUntil: null,
    });
    await expect(lockPilot(revision + 1, false)).rejects.toThrow("FORBIDDEN");
    await expect(pilotCommand("request", revision + 1)).rejects.toThrow(
      "INVALID_STATE",
    );
  },
  15000,
);

it("keeps an identifiable organization policy restrictive when its staff flags are malformed", async () => {
  const local = await localReviewer();
  config({
    ...orgPolicy,
    staff: [{ ...designated, pilotApprover: "true" }],
  });
  expect(organization()).toBeUndefined();
  await lockPilot(0);
  const current = await active(ownerSid);
  expect(current.pilotOrganization).toBe(true);
  expect(current.pilotCandidates).toBe(0);
  expect(current.pilotReview).toEqual({
    eligible: 0,
    organization: true,
    pendingUntil: null,
  });
  expect((await active(local)).pilotReview).toBeUndefined();
  await expect(lockPilot(1, false)).rejects.toThrow("FORBIDDEN");
  await expect(pilotCommand("replace", 1)).rejects.toThrow("INVALID_STATE");
  await expect(login()).rejects.toThrow("FORBIDDEN");
}, 15000);

it("upgrades a pre-workspace-code solo lock before the first organization approval", async () => {
  await lockPilot(0);
  await access(
    workspace,
    false,
    async (db) => {
      db.exec("ALTER TABLE meta DROP COLUMN workspace_code");
    },
    dir,
  );
  config(orgPolicy);
  expect(await active(ownerSid)).toMatchObject({
    pilotUpgrade: true,
    pilotOrganization: true,
    pilotCandidates: 0,
  });
  await expect(lockPilot(1, false)).rejects.toThrow("FORBIDDEN");
  await lockPilot(1);
  expect((await active(ownerSid)).pilotReview).toMatchObject({
    organization: true,
    eligible: 0,
  });
  await expect(lockPilot(2, false)).rejects.toThrow("FORBIDDEN");
  const selected = await promoteStaff(designated.sub);
  await pilotCommand("replace", 2);
  await pilotCommand("request", 3);
  await request(selected, await active(selected), "pilotDecision", {
    decision: "approve",
    revision: 4,
  });
  expect((await active(ownerSid)).pilot).toEqual({
    locked: false,
    revision: 5,
  });
});

it("does not overwrite conflicting scope metadata or permit a local unlock", async () => {
  config(orgPolicy);
  const other = "a".repeat(20);
  await access(
    workspace,
    false,
    async (db) => {
      db.prepare("UPDATE meta SET workspace_code=?").run(other);
    },
    dir,
  );
  await lockPilot(0);
  await expect(lockPilot(1, false)).rejects.toThrow("FORBIDDEN");
  expect((await active(ownerSid)).pilotReview).toMatchObject({
    organization: true,
    eligible: 0,
  });
  await access(
    workspace,
    false,
    async (db) => {
      expect(
        db.prepare("SELECT workspace_code FROM meta").get()?.workspace_code,
      ).toBe(other);
    },
    dir,
  );
});

it("hides an otherwise valid publication while its federated author is suspended", async () => {
  const sid = await login();
  const author = await active(sid);
  const observer = await login(second.sub);
  const created = await request(sid, author, "create", {
    title: "Synthetic contribution",
    source: "Mock record",
    role: "test",
    evidence: "Sample",
  });
  if (!created.body.ok || !created.body.workspace) throw Error("create");
  const { id, version } = created.body.workspace.items[0];
  await manage("verify", { id, version, revision: 1 });
  await manage("grant", { id, version, revision: 2 });
  await request(sid, author, "confirm", { id, version, revision: 3 });
  await request(sid, author, "share", { id, version, revision: 4 });
  const credential = { name: first.name, role: "test", version };
  expect((await active(observer)).credentials).toEqual([credential]);
  config({ staff: [second] });
  expect(await state(sid)).toBeNull();
  expect((await active(observer)).credentials).toEqual([]);
  expect((await active(ownerSid)).items[0].shared).toBe(true);
  config();
  expect((await active(observer)).credentials).toEqual([credential]);
}, 15000);
