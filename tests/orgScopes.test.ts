import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  organization,
  organizations,
  pilotOrganization,
} from "../server/organization";
import { staffIdentity } from "../server/federation";
import { execute, federatedLogin } from "../server/service";
import { memberGuard } from "./memberGuard";

const env = "CURNUL_OIDC_CONFIG";
const issuer = "https://issuer.example.invalid";
const clientId = "synthetic-client";
const provider = {
  issuer,
  clientId,
  appOrigin: "https://app.example.invalid",
  authorize: issuer + "/authorize",
  token: issuer + "/token",
  jwks: issuer + "/keys",
  clientSecret: randomBytes(24).toString("hex"),
  flowKey: randomBytes(32).toString("hex"),
};
const person = {
  sub: "shared-subject",
  name: "Sample Participant",
  role: "member",
};
const observer = { ...person, role: "viewer" };
const first = {
  workspace: "a".repeat(20),
  staff: [person],
  pilotReview: "organization",
};
const second = { workspace: "b".repeat(20), staff: [observer] };
const scopes = Array.from({ length: 11 }, (_, i) => ({
  workspace: i.toString(16).padStart(20, "0"),
  staff: [person],
}));

function configure(fields: object) {
  vi.stubEnv(env, JSON.stringify({ ...provider, ...fields }));
}
afterEach(() => vi.unstubAllEnvs());

it("keeps legacy and singleton sign-in while rejecting explicit mismatches", () => {
  for (const fields of [first, { workspaces: [first] }]) {
    configure(fields);
    expect(organizations()).toEqual([{ ...provider, ...first }]);
    expect(organization()).toEqual(organization(first.workspace));
    expect(organization(second.workspace)).toBeUndefined();
    expect(staffIdentity(issuer, clientId, person.sub).workspace).toBe(
      first.workspace,
    );
    expect(() =>
      staffIdentity(issuer, clientId, person.sub, second.workspace),
    ).toThrow("FORBIDDEN");
  }
});

it("requires an exact workspace for multiple memberships and allows ten workspaces at 16 KiB", () => {
  const raw = JSON.stringify({ ...provider, workspaces: scopes.slice(0, 10) });
  vi.stubEnv(env, raw.padEnd(16384));
  expect(organizations()).toHaveLength(10);
  expect(organization()).toBeUndefined();
  expect(organization(scopes[9].workspace)).toEqual({
    ...provider,
    ...scopes[9],
  });
  expect(() => staffIdentity(issuer, clientId, person.sub)).toThrow(
    "FORBIDDEN",
  );
  expect(() =>
    staffIdentity(issuer, clientId, person.sub, scopes[10].workspace),
  ).toThrow("FORBIDDEN");
  vi.stubEnv(env, raw.padEnd(16385));
  expect(organizations()).toEqual([]);
});

it("rejects the entire configuration for mixed formats, overrides and invalid siblings", () => {
  const workspaces = [first, second];
  for (const fields of [
    { workspaces: [] },
    { workspaces: scopes },
    { workspaces: [first, first] },
    { workspaces: [first, null] },
    { workspaces: [first, { ...second, staff: [] }] },
    { workspaces: [first, { ...second, staff: [person, observer] }] },
    {
      workspaces: [
        first,
        { ...second, staff: [{ ...observer, pilotApprover: true }] },
      ],
    },
    { workspaces, ...first },
    { workspaces, workspace: first.workspace },
    { workspaces, staff: [person] },
    { workspaces, pilotReview: "organization" },
    { workspaces, token: "https://other.example.invalid/token" },
    ...Object.entries(provider).map(([key, value]) => ({
      workspaces: [first, { ...second, [key]: value }],
    })),
  ]) {
    configure(fields);
    expect(organizations()).toEqual([]);
    expect(organization(first.workspace)).toBeUndefined();
    expect(() =>
      staffIdentity(issuer, clientId, person.sub, first.workspace),
    ).toThrow("FORBIDDEN");
  }
});

it("retains recognizable pilot restrictions without authorizing anyone on invalid configuration", () => {
  for (const workspaces of [
    [first, { ...second, staff: [] }],
    [second, { ...first, pilotReview: null }],
    [{ ...first, pilotReview: undefined }, first],
    [...scopes, first],
  ]) {
    configure({ workspaces });
    expect(pilotOrganization(first.workspace)).toBeNull();
    expect(pilotOrganization(second.workspace)).toBeUndefined();
  }
});

describe("workspace-scoped federation", () => {
  let dir: string;
  const login = (workspace?: string, sub = person.sub) =>
    federatedLogin(issuer, clientId, sub, dir, workspace);
  async function state(sid: string) {
    const { body } = await execute({ action: "state" }, sid, dir);
    if (!body.ok) throw Error("State failed");
    return body.workspace;
  }
  async function active(sid: string) {
    const w = await state(sid);
    if (!w) throw Error("Missing session");
    return w;
  }
  async function register(organization: string) {
    const { cookie, body } = await execute(
      {
        action: "register",
        name: "Example Owner",
        organization,
        password: randomUUID(),
      },
      "",
      dir,
    );
    if (!cookie || !body.ok || !body.workspace)
      throw Error("Registration failed");
    return { sid: cookie, workspace: body.workspace.code };
  }
  async function request(sid: string, action: string, fields: object) {
    const w = await active(sid);
    return execute(
      { action, actorId: w.actor.id, sessionTag: w.sessionTag, ...fields },
      sid,
      dir,
    );
  }
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "curnul-scopes-"));
  });
  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  async function linkedWorkspaces() {
    const a = await register("Sample Alpha"),
      b = await register("Sample Beta");
    const alpha = { workspace: a.workspace, staff: [person] };
    const beta = {
      workspace: b.workspace,
      staff: [{ ...observer, name: "Beta Observer" }],
    };
    configure({ workspaces: [alpha, beta] });
    const sid = await login(a.workspace);
    const member = await active(sid);
    const input = {
      action: "switchWorkspace",
      actorId: member.actor.id,
      sessionTag: member.sessionTag,
      workspace: b.workspace,
    };
    return { a, b, alpha, beta, sid, member, input };
  }

  it("switches both ways with independent identities, private views and a bounded session", async () => {
    const { a, b, sid, member, input } = await linkedWorkspaces();
    expect(member).toHaveProperty("canSwitchWorkspace", true);
    for (const hidden of [
      b.workspace,
      "Beta Observer",
      "Sample Beta",
      person.sub,
    ])
      expect(JSON.stringify(member)).not.toContain(hidden);
    const sibling = await login(a.workspace);
    const expires = member.sessions[0].expires;
    const next = await execute(input, sid, dir);
    if (!next.cookie) throw Error("Missing destination session");
    expect(next.cookie.split(".")[1]).not.toBe(sid.split(".")[1]);
    expect(await state(sid)).toBeNull();
    expect((await active(sibling)).actor).toEqual(member.actor);
    const viewer = await active(next.cookie);
    expect(next.body).toEqual({ ok: true, workspace: viewer });
    expect(viewer).toMatchObject({
      code: b.workspace,
      organization: "Sample Beta",
      actor: { role: "viewer", name: "Beta Observer" },
      federated: true,
      canSwitchWorkspace: true,
    });
    expect(viewer.sessionTag).not.toBe(member.sessionTag);
    expect(viewer.sessions[0].expires).toBeLessThanOrEqual(expires);
    expect(next.cookieExpires).toBe(viewer.sessions[0].expires);
    for (const hidden of [
      a.workspace,
      member.actor.id,
      person.name,
      "Sample Alpha",
      person.sub,
      sid,
    ])
      expect(JSON.stringify(next.body)).not.toContain(hidden);
    for (const [owner, action, id] of [
      [a.sid, "switchWorkspaceOut", member.actor.id],
      [b.sid, "switchWorkspaceIn", viewer.actor.id],
    ]) {
      const snapshot = await active(owner);
      expect(snapshot.federatedIds).toEqual([id]);
      expect(snapshot.audit[0]).toMatchObject({
        actor: "staff",
        action,
        target: "",
      });
    }
    await request(a.sid, "setRole", {
      ...memberGuard(await active(a.sid), member.actor.id),
      role: "reviewer",
    });
    const back = await request(next.cookie, "switchWorkspace", {
      workspace: a.workspace,
    });
    if (!back.cookie) throw Error("Missing return session");
    expect(await state(next.cookie)).toBeNull();
    const returned = await active(back.cookie);
    expect(returned.actor).toEqual({ ...member.actor, role: "reviewer" });
    expect(returned.sessions[0].expires).toBeLessThanOrEqual(
      viewer.sessions[0].expires,
    );
    await expect(execute(input, back.cookie, dir)).rejects.toThrow(
      "UNAUTHORIZED",
    );
  }, 15000);

  it("rejects unbound or malformed switches before consuming a session", async () => {
    const { a, b, sid, input } = await linkedWorkspaces();
    expect(await active(a.sid)).not.toHaveProperty("canSwitchWorkspace");
    await expect(
      request(a.sid, "switchWorkspace", { workspace: b.workspace }),
    ).rejects.toThrow("FORBIDDEN");
    for (const key of ["workspace", "sessionTag", "actorId"]) {
      const incomplete: Record<string, unknown> = { ...input };
      delete incomplete[key];
      await expect(execute(incomplete, sid, dir)).rejects.toThrow(
        "INVALID_INPUT",
      );
    }
    for (const fields of [
      { workspace: a.workspace },
      { workspace: " " + b.workspace },
      { workspace: [b.workspace] },
      { sub: person.sub },
      { role: "member" },
      { binding: "untrusted" },
    ])
      await expect(execute({ ...input, ...fields }, sid, dir)).rejects.toThrow(
        "INVALID_INPUT",
      );
    for (const fields of [{ actorId: "other" }, { sessionTag: "stale" }])
      await expect(execute({ ...input, ...fields }, sid, dir)).rejects.toThrow(
        "UNAUTHORIZED",
      );
    await expect(
      execute({ ...input, workspace: first.workspace }, sid, dir),
    ).rejects.toThrow("FORBIDDEN");
    expect((await active(sid)).sessionTag).toBe(input.sessionTag);
    expect((await active(b.sid)).federatedIds).toEqual([]);
  }, 15000);

  it("rechecks both configured memberships and never links matching display names", async () => {
    const { a, b, alpha, beta, sid, input } = await linkedWorkspaces();
    configure({ workspaces: [alpha] });
    expect(await active(sid)).not.toHaveProperty("canSwitchWorkspace");
    const replacement = { ...person, sub: "different-subject" };
    configure({ workspaces: [alpha, { ...beta, staff: [replacement] }] });
    expect(await active(sid)).not.toHaveProperty("canSwitchWorkspace");
    await expect(execute(input, sid, dir)).rejects.toThrow("FORBIDDEN");
    expect((await active(sid)).code).toBe(a.workspace);
    configure({ workspaces: [{ ...alpha, staff: [replacement] }, beta] });
    await expect(execute(input, sid, dir)).rejects.toThrow("UNAUTHORIZED");
    expect((await active(b.sid)).federatedIds).toEqual([]);
  }, 15000);

  it("keeps the source revoked when a removed target account blocks entry", async () => {
    const { b, sid, input } = await linkedWorkspaces();
    const target = await login(b.workspace);
    const { actor } = await active(target);
    await request(b.sid, "remove", memberGuard(await active(b.sid), actor.id));
    await expect(execute(input, sid, dir)).rejects.toThrow("FORBIDDEN");
    expect(await state(sid)).toBeNull();
    expect(await state(target)).toBeNull();
    expect((await active(b.sid)).federatedIds).toEqual([]);
    await expect(execute(input, sid, dir)).rejects.toThrow("UNAUTHORIZED");
  }, 15000);

  it("consumes the source once under concurrent replay", async () => {
    const { sid, input } = await linkedWorkspaces();
    const results = await Promise.allSettled([
      execute(input, sid, dir),
      execute(input, sid, dir),
    ]);
    const winner = results.find((r) => r.status === "fulfilled");
    if (!winner?.value.cookie) throw Error("No successful switch");
    expect(results.find((r) => r.status === "rejected")?.reason.message).toBe(
      "UNAUTHORIZED",
    );
    expect((await active(winner.value.cookie)).sessions).toHaveLength(1);
    expect(await state(sid)).toBeNull();
  }, 15000);

  it("isolates roles, revoked sessions, removed membership and same-name replacements", async () => {
    const a = await register("Sample Alpha"),
      b = await register("Sample Beta");
    const alpha = { workspace: a.workspace, staff: [person] };
    const beta = { workspace: b.workspace, staff: [observer] };
    configure({ workspaces: [alpha, beta] });
    await expect(login()).rejects.toThrow("FORBIDDEN");
    const left = await login(a.workspace),
      right = await login(b.workspace);
    const member = await active(left),
      viewer = await active(right);
    expect(member).toMatchObject({
      code: a.workspace,
      actor: { role: "member", name: person.name },
    });
    expect(viewer).toMatchObject({
      code: b.workspace,
      actor: { role: "viewer", name: person.name },
    });
    expect(viewer.actor.id).not.toBe(member.actor.id);
    expect((await active(a.sid)).federatedIds).toEqual([member.actor.id]);
    expect((await active(b.sid)).federatedIds).toEqual([viewer.actor.id]);

    configure({
      workspaces: [
        beta,
        { ...alpha, staff: [{ ...person, sub: "replacement" }] },
      ],
    });
    expect(await state(left)).toBeNull();
    await expect(login()).rejects.toThrow("FORBIDDEN");
    await expect(
      execute(
        {
          action: "revokeOthers",
          actorId: member.actor.id,
          sessionTag: member.sessionTag,
        },
        left,
        dir,
      ),
    ).rejects.toThrow("UNAUTHORIZED");
    await expect(login(a.workspace)).rejects.toThrow("FORBIDDEN");
    await expect(login(a.workspace, "replacement")).rejects.toThrow(
      "NAME_TAKEN",
    );
    expect((await active(right)).actor).toEqual(viewer.actor);
    expect((await active(a.sid)).suspendedReviewerIds).toEqual([
      member.actor.id,
    ]);
    expect((await active(b.sid)).suspendedReviewerIds).toEqual([]);

    configure({ workspaces: [beta, alpha] });
    const restored = await login(a.workspace);
    const source = await active(restored);
    expect(source.actor).toEqual(member.actor);
    await request(
      a.sid,
      "remove",
      memberGuard(await active(a.sid), member.actor.id),
    );
    expect(await state(restored)).toBeNull();
    await expect(
      execute(
        {
          action: "switchWorkspace",
          actorId: source.actor.id,
          sessionTag: source.sessionTag,
          workspace: b.workspace,
        },
        restored,
        dir,
      ),
    ).rejects.toThrow("UNAUTHORIZED");
    await expect(login(a.workspace)).rejects.toThrow("FORBIDDEN");
    expect((await active(right)).actor).toEqual(viewer.actor);
    expect((await active(await login(b.workspace))).actor).toEqual(
      viewer.actor,
    );
  }, 15000);

  it("grants pilot approval only where the shared reviewer is designated", async () => {
    const a = await register("Sample Alpha"),
      b = await register("Sample Beta");
    configure({
      workspaces: [
        {
          ...first,
          workspace: a.workspace,
          staff: [{ ...person, pilotApprover: true }],
        },
        { ...first, workspace: b.workspace },
      ],
    });
    for (const { sid, workspace } of [a, b]) {
      const initial = await login(workspace);
      const id = (await active(initial)).actor.id;
      await request(sid, "setRole", {
        ...memberGuard(await active(sid), id),
        role: "reviewer",
      });
      expect(await state(initial)).toBeNull();
      await request(sid, "setPilot", {
        revision: 0,
        locked: true,
        requireReview: false,
      });
    }
    const selected = await login(a.workspace),
      ordinary = await login(b.workspace);
    expect((await active(a.sid)).pilotReview?.eligible).toBe(1);
    expect((await active(b.sid)).pilotReview?.eligible).toBe(0);
    expect((await active(ordinary)).pilotReview).toBeUndefined();
    await request(a.sid, "pilotDecision", { decision: "request", revision: 1 });
    await expect(
      request(ordinary, "pilotDecision", { decision: "approve", revision: 1 }),
    ).rejects.toThrow("FORBIDDEN");
    await request(selected, "pilotDecision", {
      decision: "approve",
      revision: 2,
    });
    expect((await active(a.sid)).pilot.locked).toBe(false);
    expect((await active(b.sid)).pilot.locked).toBe(true);
  }, 15000);
});
