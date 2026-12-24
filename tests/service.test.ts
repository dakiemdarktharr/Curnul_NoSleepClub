import { memberGuard } from "./memberGuard";
import { DatabaseSync } from "node:sqlite";
import { archive, recover } from "../server/recovery";
import { it, expect, afterEach, vi } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execute } from "../server/service";
import { access } from "../server/storage";
import { get, head, put, BlobPreconditionFailedError } from "@vercel/blob";
vi.mock("@vercel/blob", () => ({
  get: vi.fn(),
  head: vi.fn(),
  BlobNotFoundError: class extends Error {},
  put: vi.fn(),
  BlobPreconditionFailedError: class extends Error {},
}));
const temp: string[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
  for (const path of temp.splice(0))
    await rm(path, { recursive: true, force: true });
});
async function directory() {
  let path = await mkdtemp(join(tmpdir(), "curnul-test-"));
  temp.push(path);
  return path;
}
const password = "fictional sample only 647";
async function auth(path: string, fields: Record<string, unknown>) {
  const r = await execute({ ...fields, password }, "", path);
  if (!r.cookie || !r.body.ok || !r.body.workspace) throw Error("Login failed");
  const { code, sessionTag, actor } = r.body.workspace;
  const call = (action: string, args: Record<string, unknown> = {}) =>
    execute({ action, ...args, actorId: actor.id, sessionTag }, r.cookie, path);
  const guard = async (id: string) => {
    const { body } = await call("state");
    if (!body.ok || !body.workspace) throw Error("Missing owner state");
    return memberGuard(body.workspace, id);
  };
  return { code, call, cookie: r.cookie, actor, sessionTag, guard };
}
const register = (dir: string) =>
  auth(dir, { action: "register", organization: "Demo Org", name: "Owner" });
it("persists data across opens, hides secrets and scopes accounts to the workspace", async () => {
  const dir = await directory(),
    a = await register(dir),
    b = await register(dir);
  const saved = await a.call("create", {
    title: "Fixture one",
    source: "X-1",
    role: "write",
    evidence: "Synthetic only",
  });
  if (!saved.body.ok) throw Error();
  const item = saved.body.workspace!.items[0];
  expect(JSON.stringify((await a.call("state")).body)).toContain("Fixture one");
  expect(JSON.stringify((await b.call("state")).body)).not.toContain(
    "Fixture one",
  );
  await expect(
    b.call("verify", {
      id: item.id,
      version: item.version,
      revision: item.history.length,
    }),
  ).rejects.toThrow("NOT_FOUND");
  await expect(
    a.call("verify", {
      id: item.id,
      version: item.version,
      revision: item.history.length,
    }),
  ).rejects.toThrow("SELF_REVIEW");
  const raw = await readFile(join(dir, a.code + ".sqlite"));
  expect(raw.includes(password)).toBe(false);
  expect(raw.includes(a.cookie)).toBe(false);
  expect(JSON.stringify(saved)).not.toContain("secret");
  await a.call("logout");
  expect((await a.call("state")).body).toEqual({ ok: true, workspace: null });
  const next = await auth(dir, {
    action: "login",
    code: a.code,
    name: "Owner",
  });
  expect(next.sessionTag).not.toBe(a.sessionTag);
  await expect(
    execute(
      {
        action: "invite",
        role: "member",
        actorId: a.actor.id,
        sessionTag: a.sessionTag,
      },
      next.cookie,
      dir,
    ),
  ).rejects.toThrow("UNAUTHORIZED");
}, 15000);
it("consumes invites once, rejects owner grants and removes all sessions when role changes", async () => {
  const dir = await directory(),
    admin = await register(dir);
  await expect(admin.call("invite", { role: "owner" })).rejects.toThrow(
    "INVALID_INPUT",
  );
  const res = await admin.call("invite", { role: "member" });
  if (!res.body.ok) throw Error();
  const invite = res.body.invite;
  const member = await auth(dir, {
    action: "join",
    name: "Contributor",
    invite,
    role: "owner",
  });
  expect(member.actor.role).toBe("member");
  await expect(
    auth(dir, { action: "join", name: "Other", invite }),
  ).rejects.toThrow("INVALID_INVITE");
  await expect(member.call("invite", { role: "reviewer" })).rejects.toThrow(
    "FORBIDDEN",
  );
  await expect(member.call("analyze")).rejects.toThrow("FORBIDDEN");
  await expect(admin.call("analyze")).rejects.toThrow("NOT_CONFIGURED");
  await admin.call("setRole", {
    ...(await admin.guard(member.actor.id)),
    role: "reviewer",
  });
  await expect(member.call("create")).rejects.toThrow("UNAUTHORIZED");
  const reviewer = await auth(dir, {
    action: "login",
    name: "Contributor",
    code: admin.code,
  });
  expect(reviewer.actor.role).toBe("reviewer");
  await admin.call("remove", await admin.guard(reviewer.actor.id));
  expect((await reviewer.call("state")).body).toEqual({
    ok: true,
    workspace: null,
  });
  await expect(admin.call("remove", { id: admin.actor.id })).rejects.toThrow(
    "FORBIDDEN",
  );
}, 15000);
it("expires sessions and enforces account throttling on repeated failed sign-in", async () => {
  const dir = await directory(),
    a = await register(dir);
  await access(
    a.code,
    false,
    async (db) => db.exec("UPDATE sessions SET expiry=0"),
    dir,
  );
  await expect(a.call("invite")).rejects.toThrow("UNAUTHORIZED");
  const wrong = () =>
    execute(
      {
        action: "login",
        code: a.code,
        name: "Owner",
        password: "wrong synthetic password",
      },
      "",
      dir,
    );
  for (let i = 0; i < 5; i++)
    expect((await wrong()).body).toEqual({ ok: false, error: "INVALID_LOGIN" });
  await expect(wrong()).rejects.toThrow("RATE_LIMITED");
}, 20000);
it("does not overwrite a newer remote snapshot or use stale cached permissions", async () => {
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("BLOB_READ_WRITE_TOKEN", "mock-local");
  const code = "abcdef01234567890123";
  let bytes: Uint8Array;
  vi.mocked(put).mockImplementation(async (_path, payload) => {
    bytes = Buffer.from(payload as Buffer);
    return {} as never;
  });
  await access(code, true, async (db) =>
    db.exec("CREATE TABLE t (v integer); INSERT INTO t VALUES (1)"),
  );
  vi.mocked(head).mockImplementation(
    async (pathname) =>
      ({ pathname, size: bytes.length, etag: "first" }) as never,
  );
  vi.mocked(get).mockImplementation(
    async (pathname) =>
      ({
        statusCode: 200,
        stream: new Response(Buffer.from(bytes)).body,
        blob: { pathname, etag: "download-tag", size: bytes.length },
      }) as never,
  );
  const read = () =>
    access(code, false, async (db) => db.prepare("SELECT v FROM t").get()!.v);
  expect(await read()).toBe(1);
  expect(get).toHaveBeenCalledWith(expect.any(String), {
    access: "private",
    useCache: false,
    abortSignal: expect.any(AbortSignal),
  });
  expect(put).toHaveBeenCalledTimes(1);
  vi.mocked(put).mockRejectedValueOnce(new BlobPreconditionFailedError());
  await expect(
    access(code, false, async (db) => db.exec("UPDATE t SET v=2")),
  ).rejects.toThrow("CONFLICT");
  expect(put).toHaveBeenLastCalledWith(
    expect.any(String),
    expect.any(Buffer),
    expect.objectContaining({ ifMatch: "first", access: "private" }),
  );
  expect(await read()).toBe(1);
});

it("rejects stale publication after permission is revoked then re-granted", async () => {
  const dir = await directory(),
    admin = await register(dir);
  const token = await admin.call("invite", { role: "member" });
  if (!token.body.ok) throw Error();
  const m = await auth(dir, {
    action: "join",
    name: "Demo member",
    invite: token.body.invite,
  });
  let ref: Record<string, unknown> = {};
  async function act(
    as: typeof m,
    action: string,
    fields: Record<string, unknown> = {},
  ) {
    const res = await as.call(action, { ...ref, ...fields });
    if (!res.body.ok) throw Error();
    const item = res.body.workspace!.items[0];
    ref = { id: item.id, version: item.version, revision: item.history.length };
    return res.body;
  }
  await act(m, "create", {
    title: "Synthetic",
    role: "write",
    source: "T1",
    evidence: "Fake",
  });
  await act(admin, "verify");
  await act(m, "confirm");
  await act(admin, "grant");
  const first = { ...ref };
  const walletCall = await m.call("wallet", { selection: [first] });
  if (!walletCall.body.ok) throw Error();
  expect(walletCall.body.wallet?.credentials).toEqual([
    { name: "Demo member", role: "write", version: 1 },
  ]);
  const refreshed = walletCall.body.workspace!.items[0];
  ref = { ...ref, revision: refreshed.history.length };
  await expect(
    m.call("wallet", { selection: [ref, { ...ref, id: "missing" }] }),
  ).rejects.toThrow("STALE_VERSION");
  const stillValid = await m.call("state");
  if (!stillValid.body.ok) throw Error();
  expect(stillValid.body.workspace!.items[0].history.length).toBe(ref.revision);
  const old = ref;
  await act(admin, "revoke");
  await act(admin, "grant");
  await expect(m.call("share", old)).rejects.toThrow("STALE_VERSION");
  const result = await act(m, "export");
  expect(result.credential?.name).toEqual("Demo member");
  expect(result.workspace!.items[0].shared).toBe(false);
  await act(m, "share");
  const backup = await access(
    admin.code,
    false,
    async (db) => {
      expect(() => archive(db, "d".repeat(20))).toThrow("WORKSPACE_MISMATCH");
      return archive(db, admin.code);
    },
    dir,
  );
  expect(backup.toString()).not.toContain(m.cookie);
  expect(backup.toString()).not.toContain("Demo member");
  await act(admin, "revoke");
  await admin.call("remove", await admin.guard(m.actor.id));
  const active = join(dir, admin.code + ".sqlite");
  const before = await readFile(active);
  const output = join(dir, "quarantine.sqlite");
  expect(() => recover(backup, "f".repeat(20), output)).toThrow(
    "WORKSPACE_MISMATCH",
  );
  const damaged = Buffer.from(
    backup.toString().replace("Synthetic", "Tampered"),
  );
  expect(() => recover(damaged, admin.code, output)).toThrow("INVALID_ARCHIVE");
  expect(() => recover(backup, admin.code, active)).toThrow();
  recover(backup, admin.code, output);
  const restored = new DatabaseSync(output, { readOnly: true });
  try {
    expect(
      restored.prepare("PRAGMA integrity_check").get()?.integrity_check,
    ).toBe("ok");
    expect(restored.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    expect(
      restored
        .prepare("SELECT name FROM sqlite_schema WHERE type='table'")
        .all(),
    ).toEqual([{ name: "recovered_items" }]);
    expect(
      restored.prepare("SELECT * FROM recovered_items").all(),
    ).toMatchObject([
      {
        title: "Synthetic",
        source: "T1",
        evidence: "Fake",
        role: "write",
        version: 1,
        state: "pending",
        shared: 0,
        confirmed: 0,
        granted: 0,
      },
    ]);
  } finally {
    restored.close();
  }
  expect(await readFile(active)).toEqual(before);
  const removed = await m.call("state");
  expect(removed.body).toEqual({ ok: true, workspace: null });
  const after = await admin.call("state");
  if (!after.body.ok) throw Error();
  expect(after.body.workspace!.items[0].shared).toBe(false);
}, 15000);

it("replays only rejected writes on fresh snapshots and stops after revocation", async () => {
  const dir = await directory(),
    admin = await register(dir);
  const file = join(dir, admin.code + ".sqlite");
  let bytes = await readFile(file),
    tag = 1;
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("BLOB_READ_WRITE_TOKEN", "mock-local");
  vi.mocked(head).mockImplementation(
    async (pathname) =>
      ({ pathname, size: bytes.length, etag: String(tag) }) as never,
  );
  vi.mocked(get).mockImplementation(
    async (pathname) =>
      ({
        statusCode: 200,
        stream: new Response(Buffer.from(bytes)).body,
        blob: { pathname, size: bytes.length },
      }) as never,
  );
  const args = {
    action: "create",
    actorId: admin.actor.id,
    sessionTag: admin.sessionTag,
    title: "Concurrent",
    role: "test",
    source: "SYN",
    evidence: "Synthetic",
    requestId: crypto.randomUUID(),
  };
  vi.mocked(put)
    .mockImplementationOnce(async () => {
      await admin.call("sync", { source: "sop" });
      bytes = await readFile(file);
      tag++;
      throw new BlobPreconditionFailedError();
    })
    .mockImplementationOnce(async (_key, body, options) => {
      expect(options.ifMatch).toBe("2");
      bytes = Buffer.from(body as Buffer);
      tag++;
      return {} as never;
    });
  const result = await execute(args, admin.cookie);
  if (!result.body.ok) throw Error();
  expect(result.body.workspace?.inbox?.pending).toHaveLength(5);
  expect(result.body.workspace?.items).toHaveLength(1);
  vi.mocked(put).mockImplementationOnce(async () => {
    await admin.call("logout");
    bytes = await readFile(file);
    tag++;
    throw new BlobPreconditionFailedError();
  });
  await expect(
    execute(
      { ...args, source: "OTHER", requestId: crypto.randomUUID() },
      admin.cookie,
    ),
  ).rejects.toThrow("UNAUTHORIZED");
  expect(put).toHaveBeenCalledTimes(3);
}, 15000);

it("rechecks access across assignments, personal activity, session rotation and old requests", async () => {
  const dir = await directory(),
    admin = await register(dir);
  async function joinReviewer(name: string) {
    const r = await admin.call("invite", { role: "reviewer" });
    if (!r.body.ok) throw Error();
    return auth(dir, { action: "join", name, invite: r.body.invite });
  }
  const a = await joinReviewer("Synthetic A"),
    b = await joinReviewer("Synthetic B");
  const created = await admin.call("create", {
    title: "Scope fixture",
    role: "write",
    source: "Synthetic-001",
    evidence: "PRIVATE-SCOPE",
  });
  if (!created.body.ok) throw Error();
  const { id, version } = created.body.workspace!.items[0];
  const assign = (reviewer: string, revision: number) =>
    admin.call("assignReviewer", { id, version, revision, reviewer });
  const assertHidden = async (person: typeof a) => {
    for (const action of ["state", "profile", "assessment"]) {
      const result = await person.call(action);
      if (!result.body.ok) throw Error();
      expect(result.body.workspace!.items).toEqual([]);
      expect(JSON.stringify(result.body)).not.toMatch(
        /Scope fixture|PRIVATE-SCOPE/,
      );
      if (action === "profile")
        expect(result.body.workspace!.activity).toEqual([]);
    }
  };
  await assertHidden(a);
  await assign(a.actor.id, 1);
  const vote = { id, version, revision: 2, requestId: "synthetic-check" };
  await a.call("verify", vote);
  expect(JSON.stringify((await a.call("profile")).body)).toContain(
    "Scope fixture",
  );
  await assign(b.actor.id, 3);
  await assertHidden(a);
  await expect(a.call("verify", vote)).rejects.toThrow("NOT_FOUND");
  await expect(a.call("grant", { id, version, revision: 4 })).rejects.toThrow(
    "NOT_FOUND",
  );
  await assign(a.actor.id, 4);
  await assertHidden(b);
  await expect(a.call("grant", { id, version, revision: 3 })).rejects.toThrow(
    "STALE_VERSION",
  );
  await a.call("grant", { id, version, revision: 5 });
  await assign("", 6);
  await assertHidden(a);
  await assign(a.actor.id, 7);
  for (const role of ["member", "reviewer"])
    await admin.call("setRole", { ...(await admin.guard(a.actor.id)), role });
  await expect(a.call("profile")).rejects.toThrow("UNAUTHORIZED");
  const back = await auth(dir, {
    action: "login",
    name: a.actor.name,
    code: admin.code,
  });
  await assertHidden(back);
  await expect(
    back.call("revoke", { id, version, revision: 9 }),
  ).rejects.toThrow("NOT_FOUND");
}, 15000);

it("rechecks read-only snapshots after another instance revokes a session", async () => {
  const dir = await directory(),
    owner = await register(dir);
  await owner.call("create", {
    title: "Synthetic",
    evidence: "Private",
    source: "R-1",
    role: "write",
  });
  let bytes = await readFile(join(dir, owner.code + ".sqlite"));
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("BLOB_READ_WRITE_TOKEN", "mock-local");
  let n = 0;
  vi.mocked(head).mockImplementation(async (pathname) => {
    if (++n === 2) {
      await owner.call("logout");
      bytes = await readFile(join(dir, owner.code + ".sqlite"));
    }
    return {
      pathname,
      size: bytes.length,
      etag: n === 1 ? "old" : "current",
    } as never;
  });
  vi.mocked(get).mockImplementation(
    async (pathname) =>
      ({
        statusCode: 200,
        blob: { pathname, size: 0 },
        stream: new Response(Buffer.from(bytes)).body,
      }) as never,
  );
  const result = await execute({ action: "state" }, owner.cookie);
  expect(result.body).toEqual({ ok: true, workspace: null });
  expect(get).toHaveBeenCalledTimes(2);
  expect(put).not.toHaveBeenCalled();
}, 15000);
it("does not return a stale workspace after the sample provider finishes", async () => {
  const dir = await directory(),
    owner = await register(dir);
  vi.stubEnv("VNPT_WORKSPACE_CODE", owner.code);
  const vnpt = await import("../server/vnpt");
  const enabled = vi.spyOn(vnpt, "vnptConfigured").mockReturnValue(true);
  const sample = vi
    .spyOn(vnpt, "analyzeVnptSample")
    .mockImplementation(async () => {
      await owner.call("logout");
      return { ok: true, text: "Synthetic result" };
    });
  try {
    await expect(owner.call("analyze")).rejects.toThrow("UNAUTHORIZED");
    expect(sample).toHaveBeenCalledTimes(1);
  } finally {
    enabled.mockRestore();
    sample.mockRestore();
  }
}, 15000);

it("waits for another SQLite connection before executing the callback exactly once", async () => {
  const dir = await directory(),
    owner = await register(dir);
  const holder = new DatabaseSync(join(dir, owner.code + ".sqlite"));
  let calls = 0;
  try {
    holder.exec("BEGIN IMMEDIATE; UPDATE meta SET organization='Fresh'");
    const read = access(
      owner.code,
      false,
      async (db) => {
        calls++;
        return db.prepare("SELECT organization FROM meta").get()!.organization;
      },
      dir,
    );
    const timer = setTimeout(() => holder.exec("COMMIT"), 100);
    try {
      await expect(read).resolves.toBe("Fresh");
    } finally {
      clearTimeout(timer);
    }
    expect(calls).toBe(1);
  } finally {
    holder.close();
  }
}, 15000);

async function currentWorkspace(client: Awaited<ReturnType<typeof auth>>) {
  const { body } = await client.call("state");
  if (!body.ok || !body.workspace) throw Error("inactive");
  return body.workspace;
}

it("lists opaque active sessions only for the caller and revokes one or all others without exposing identifiers", async () => {
  const dir = await directory(),
    first = await register(dir);
  const other = () =>
    auth(dir, { action: "login", name: "Owner", code: first.code });
  const second = await other(),
    third = await other();
  const invitation = await first.call("invite", { role: "viewer" });
  if (!invitation.body.ok) throw Error();
  const viewer = await auth(dir, {
    action: "join",
    name: "Demo viewer",
    invite: invitation.body.invite,
  });
  const current = (await currentWorkspace(first)).sessions;
  const foreign = (await currentWorkspace(viewer)).sessions;
  expect(foreign).toHaveLength(1);
  expect(current).toHaveLength(3);
  expect(current.map((s) => s.current)).toEqual([true, false, false]);
  expect(new Set(current.map((s) => s.id)).size).toBe(3);
  for (const session of current) {
    expect(session).toEqual({
      id: expect.stringMatching(/^[0-9a-f]{32}$/),
      current: expect.any(Boolean),
      expires: expect.any(Number),
    });
    expect(session.expires).toBeGreaterThan(Date.now());
  }
  const digests = await access(
    first.code,
    false,
    async (db) =>
      db
        .prepare("SELECT digest FROM sessions")
        .all()
        .map((s) => String(s.digest)),
    dir,
  );
  for (const value of [
    ...digests,
    first.cookie,
    second.cookie,
    second.sessionTag,
    foreign[0].id,
  ])
    expect(JSON.stringify(current)).not.toContain(value);
  for (const id of [current[0].id, foreign[0].id, "0".repeat(32)])
    await expect(first.call("revokeSession", { id })).rejects.toThrow(
      "NOT_FOUND",
    );
  await expect(first.call("revokeSession", { id: digests[0] })).rejects.toThrow(
    "INVALID_INPUT",
  );
  await expect(
    execute(
      {
        action: "revokeOthers",
        actorId: first.actor.id,
        sessionTag: third.sessionTag,
      },
      first.cookie,
      dir,
    ),
  ).rejects.toThrow("UNAUTHORIZED");
  const id = (await currentWorkspace(second)).sessions[0].id;
  await first.call("revokeSession", { id });
  expect((await second.call("state")).body).toEqual({
    ok: true,
    workspace: null,
  });
  await expect(first.call("revokeSession", { id })).rejects.toThrow(
    "NOT_FOUND",
  );
  expect((await currentWorkspace(third)).sessions).toHaveLength(2);
  await first.call("revokeOthers");
  await first.call("revokeOthers");
  expect((await third.call("state")).body).toEqual({
    ok: true,
    workspace: null,
  });
  expect((await currentWorkspace(viewer)).sessions).toEqual(foreign);
  const remaining = await currentWorkspace(first);
  expect(remaining.sessions).toEqual([current[0]]);
  expect(
    remaining.audit.slice(0, 3).map((row) => [row.action, row.target]),
  ).toEqual([
    ["revokeOthers", ""],
    ["revokeOthers", ""],
    ["revokeSession", ""],
  ]);
  await first.call("logout");
  expect((await first.call("state")).body).toEqual({
    ok: true,
    workspace: null,
  });
}, 20000);

it("omits expired sessions and does not allow revoking them", async () => {
  const dir = await directory(),
    owner = await register(dir);
  await access(
    owner.code,
    false,
    async (db) => {
      db.prepare("INSERT INTO sessions VALUES (?,?,?)").run(
        "a".repeat(64),
        owner.actor.id,
        Date.now() + 100000,
      );
    },
    dir,
  );
  const expired = (await currentWorkspace(owner)).sessions[1].id;
  await access(
    owner.code,
    false,
    async (db) => {
      db.prepare("UPDATE sessions SET expiry=0 WHERE digest=?").run(
        "a".repeat(64),
      );
    },
    dir,
  );
  expect((await currentWorkspace(owner)).sessions).toHaveLength(1);
  await expect(owner.call("revokeSession", { id: expired })).rejects.toThrow(
    "NOT_FOUND",
  );
}, 15000);

it("throttles incorrect current passwords across sessions and login, without logging out the caller", async () => {
  const dir = await directory(),
    owner = await register(dir);
  const login = { action: "login", name: "Owner", code: owner.code };
  const other = await auth(dir, login);
  const change = {
    currentPassword: "incorrect synthetic value",
    newPassword: "new fictional password",
  };
  for (let i = 0; i < 5; i++) {
    const result = await (i % 2 ? other : owner).call("changePassword", change);
    expect(result).toEqual({ body: { ok: false, error: "INVALID_LOGIN" } });
  }
  await expect(
    owner.call("changePassword", { ...change, currentPassword: password }),
  ).rejects.toThrow("RATE_LIMITED");
  await expect(execute({ ...login, password }, "", dir)).rejects.toThrow(
    "RATE_LIMITED",
  );
  expect((await currentWorkspace(other)).sessions).toHaveLength(2);
  await other.call("revokeOthers");
  expect((await currentWorkspace(other)).sessions).toHaveLength(1);
}, 25000);

it("rotates login material and revokes every session of the viewer only, including the current cookie", async () => {
  const dir = await directory(),
    owner = await register(dir);
  const invitation = await owner.call("invite", { role: "viewer" });
  if (!invitation.body.ok) throw Error();
  const first = await auth(dir, {
    action: "join",
    name: "Demo viewer",
    invite: invitation.body.invite,
  });
  const login = { action: "login", code: owner.code, name: first.actor.name };
  const second = await auth(dir, login);
  const change = {
    currentPassword: password,
    newPassword: "different synthetic passphrase",
  };
  for (const newPassword of [password, "bad", "x".repeat(129), null])
    await expect(
      first.call("changePassword", { ...change, newPassword }),
    ).rejects.toThrow("INVALID_INPUT");
  expect(await first.call("changePassword", change)).toEqual({
    cookie: "",
    body: { ok: true, workspace: null },
  });
  for (const session of [first, second]) {
    expect((await session.call("state")).body).toEqual({
      ok: true,
      workspace: null,
    });
    await expect(session.call("revokeOthers")).rejects.toThrow("UNAUTHORIZED");
  }
  const w = await currentWorkspace(owner);
  expect(w.sessions).toHaveLength(1);
  expect(w.audit[0]).toMatchObject({ action: "changePassword", target: "" });
  for (const secret of [
    password,
    change.newPassword,
    first.cookie,
    second.cookie,
  ])
    expect(JSON.stringify(w.audit)).not.toContain(secret);
  expect((await execute({ ...login, password }, "", dir)).body).toEqual({
    ok: false,
    error: "INVALID_LOGIN",
  });
  const fresh = await execute(
    { ...login, password: change.newPassword },
    "",
    dir,
  );
  if (!fresh.body.ok) throw Error();
  expect(fresh.body.workspace?.sessions).toHaveLength(1);
}, 25000);

it("discards a password change after a storage conflict without clearing the original session", async () => {
  const dir = await directory(),
    owner = await register(dir);
  const bytes = await readFile(join(dir, owner.code + ".sqlite"));
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("BLOB_READ_WRITE_TOKEN", "mock-local");
  vi.mocked(head).mockImplementation(
    async (pathname) =>
      ({ pathname, size: bytes.length, etag: "old" }) as never,
  );
  vi.mocked(get).mockImplementation(
    async (pathname) =>
      ({
        statusCode: 200,
        blob: { pathname, size: bytes.length },
        stream: new Response(Buffer.from(bytes)).body,
      }) as never,
  );
  vi.mocked(put).mockRejectedValue(new BlobPreconditionFailedError());
  await expect(
    execute(
      {
        action: "changePassword",
        actorId: owner.actor.id,
        sessionTag: owner.sessionTag,
        currentPassword: password,
        newPassword: "new synthetic login",
      },
      owner.cookie,
    ),
  ).rejects.toThrow("CONFLICT");
  expect(put).toHaveBeenCalledTimes(1);
  expect(put).toHaveBeenCalledWith(
    expect.any(String),
    expect.any(Buffer),
    expect.objectContaining({ ifMatch: "old" }),
  );
  expect((await currentWorkspace(owner)).sessions).toHaveLength(1);
  await auth(dir, { action: "login", code: owner.code, name: "Owner" });
}, 20000);

it("keeps invites independent of owner password changes and permits only the owner to close unused links", async () => {
  const dir = await directory(),
    owner = await register(dir);
  const issue = async () => {
    const { body } = await owner.call("invite", { role: "member" });
    if (!body.ok || !body.invite) throw Error();
    return body.invite;
  };
  const member = await auth(dir, {
    action: "join",
    name: "Existing",
    invite: await issue(),
  });
  const one = await issue(),
    two = await issue();
  expect(await currentWorkspace(member)).not.toHaveProperty(
    "activeInviteCount",
  );
  await expect(member.call("revokeInvites")).rejects.toThrow("FORBIDDEN");
  await access(
    owner.code,
    false,
    async (db) => {
      db.prepare("INSERT INTO invites VALUES(?,?,?)").run(
        "expired",
        "viewer",
        0,
      );
    },
    dir,
  );
  expect((await currentWorkspace(owner)).activeInviteCount).toBe(2);
  const newPassword = "rotated synthetic sample";
  await owner.call("changePassword", {
    currentPassword: password,
    newPassword,
  });
  const login = await execute(
    {
      action: "login",
      code: owner.code,
      name: owner.actor.name,
      password: newPassword,
    },
    "",
    dir,
  );
  if (!login.body.ok || !login.body.workspace) throw Error();
  expect(login.body.workspace.activeInviteCount).toBe(2);
  const { body } = await execute(
    {
      action: "revokeInvites",
      actorId: owner.actor.id,
      sessionTag: login.body.workspace.sessionTag,
    },
    login.cookie,
    dir,
  );
  if (!body.ok || !body.workspace) throw Error();
  expect(body.workspace.activeInviteCount).toBe(0);
  expect(body.workspace.audit[0]).toMatchObject({
    action: "revokeInvites",
    target: "2",
  });
  for (const invite of [one, two]) {
    expect(JSON.stringify(body.workspace.audit)).not.toContain(invite);
    await expect(
      auth(dir, { action: "join", name: "No access", invite }),
    ).rejects.toThrow("INVALID_INVITE");
  }
  expect((await currentWorkspace(member)).actor.id).toBe(member.actor.id);
}, 25000);
