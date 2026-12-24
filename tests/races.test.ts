import { memberGuard } from "./memberGuard";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, expect, it } from "vitest";
import { execute } from "../server/service";
import type { Item } from "../shared/work";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "curnul-races-"));
  return () => rm(dir, { recursive: true, force: true });
});

type Fields = Record<string, unknown>;
type Session = Awaited<ReturnType<typeof signIn>>;

async function signIn(fields: Fields) {
  const { body, cookie } = await execute(
    { ...fields, password: "Synthetic race fixture 576" },
    "",
    dir,
  );
  if (!body.ok || !body.workspace || !cookie)
    throw Error("Fixture login failed");
  const { actor, code, sessionTag } = body.workspace;
  const call = (action: string, input: Fields = {}) =>
    execute({ ...input, action, actorId: actor.id, sessionTag }, cookie, dir);
  async function read(action = "state", input: Fields = {}) {
    const result = (await call(action, input)).body;
    if (!result.ok) throw Error(result.error);
    if (!result.workspace) throw Error("Expected a workspace");
    return result.workspace;
  }
  return { actor, code, call, read };
}

function register(organization = "Demo") {
  return signIn({ action: "register", organization, name: "Owner" });
}

async function invite(owner: Session, role: "member" | "reviewer") {
  const { body } = await owner.call("invite", { role });
  if (!body.ok || !body.invite) throw Error("Expected an invite");
  return signIn({ action: "join", invite: body.invite, name: "Demo " + role });
}

const draft = (title: string, requestId = "demo-request") => ({
  title,
  requestId,
  role: "test",
  source: `Demo SOP · ${title}`,
  evidence: "Synthetic rehearsal",
});
const cursor = (item: Item) => ({
  id: item.id,
  version: item.version,
  revision: item.history.length,
});

async function assign(
  owner: Session,
  reviewer: Session,
  author: Session,
  title: string,
) {
  const created = await author.read("create", draft(title, title));
  const item = created.items.find((row) => row.title === title)!;
  const assigned = await owner.read("assignReviewer", {
    ...cursor(item),
    reviewer: reviewer.actor.id,
  });
  return assigned.items.find((row) => row.id === item.id)!;
}

it("persists one item and one creation event across concurrent retries", async () => {
  const owner = await register();
  const payload = draft("Repeated contribution");
  const responses = await Promise.all(
    Array.from({ length: 8 }, () => owner.read("create", payload)),
  );
  const [item] = responses[0].items;
  for (const response of responses) expect(response.items).toEqual([item]);
  expect(item.history.map((event) => event.action)).toEqual(["create"]);
  await expect(owner.call("create", draft("Different body"))).rejects.toThrow(
    "CONFLICT",
  );
  expect((await owner.read()).items).toEqual([item]);
});

it.each(["owner", "reviewer"])(
  "commits only the first decision when %s submits first at the same revision",
  async (first) => {
    const owner = await register();
    const reviewer = await invite(owner, "reviewer");
    const member = await invite(owner, "member");
    const item = await assign(owner, reviewer, member, "Decision");
    const [winner, loser] =
      first === "owner" ? [owner, reviewer] : [reviewer, owner];
    // A change request would be legal after verification with a fresh revision.
    const [saved] = await Promise.all([
      winner.read("verify", cursor(item)),
      expect(
        loser.call("changes", { ...cursor(item), note: "Add a sample" }),
      ).rejects.toThrow("STALE_VERSION"),
    ]);
    const persisted = (await owner.read()).items[0];
    expect(persisted).toEqual(saved.items[0]);
    expect(persisted).toMatchObject({
      state: "verified",
      reviewer: winner.actor.name,
      note: "",
    });
    expect(persisted.history.map((event) => event.action)).toEqual([
      "create",
      "assignReviewer",
      "verify",
    ]);
  },
);

it.each(["setRole", "remove"])(
  "checks the session again for a reviewer queued after %s",
  async (action) => {
    const owner = await register();
    const reviewer = await invite(owner, "reviewer");
    const item = await assign(owner, reviewer, owner, "Revoked");
    const guard = memberGuard(await owner.read(), reviewer.actor.id);
    const [updated] = await Promise.all([
      owner.read(action, {
        ...guard,
        ...(action === "setRole" ? { role: "member" } : {}),
      }),
      expect(reviewer.call("verify", cursor(item))).rejects.toThrow(
        "UNAUTHORIZED",
      ),
    ]);
    const persisted = (await owner.read()).items[0];
    expect(persisted).toEqual(updated.items[0]);
    expect(persisted.assignedReviewer).toBeUndefined();
    expect(persisted.state).toBe("pending");
    expect(persisted.history.some((event) => event.action === "verify")).toBe(
      false,
    );
    expect((await reviewer.call("state")).body).toEqual({
      ok: true,
      workspace: null,
    });
  },
);

it("rejects a write queued behind logout while preserving earlier writes", async () => {
  const owner = await register();
  const member = await invite(owner, "member");
  const [saved, logout] = await Promise.all([
    member.read("create", draft("Earlier", "first")),
    member.call("logout"),
    expect(member.call("create", draft("Late", "second"))).rejects.toThrow(
      "UNAUTHORIZED",
    ),
  ]);
  expect(logout.body).toEqual({ ok: true, workspace: null });
  expect(saved.items.map((row) => row.title)).toEqual(["Earlier"]);
  expect((await owner.read()).items).toEqual(saved.items);
});

it("reserves one reviewer only once per slot and accepts the next slot after contention", async () => {
  const owner = await register();
  const reviewer = await invite(owner, "reviewer");
  const a = await assign(owner, reviewer, owner, "First");
  const b = await assign(owner, reviewer, owner, "Second");
  const halfHour = 30 * 60 * 1000;
  const start = (Math.floor(Date.now() / halfHour) + 2) * halfHour;
  const slot = { reviewer: reviewer.actor.id, start };
  const [saved, denied] = await Promise.all([
    owner.read("reserve", { ...cursor(a), ...slot }),
    owner.call("reserve", { ...cursor(b), ...slot }),
  ]);
  expect(denied.body).toEqual({ ok: false, error: "CONFLICT" });
  expect(saved.slots).toEqual([
    expect.objectContaining({ ...slot, item: a.id }),
  ]);
  expect((await owner.read()).slots).toEqual(saved.slots);
  await owner.read("reserve", {
    ...cursor(b),
    ...slot,
    start: start + halfHour,
  });
  const final = await owner.read();
  expect(final.slots).toHaveLength(2);
  expect(final.slots).toContainEqual(saved.slots[0]);
  expect(final.slots).toContainEqual(
    expect.objectContaining({ ...slot, item: b.id, start: start + halfHour }),
  );
});

it("isolates consecutive bursts across two groups using identical request IDs", async () => {
  const [a, b] = await Promise.all([register("Alpha"), register("Beta")]);
  expect(a.code).not.toBe(b.code);
  const alpha: string[] = [],
    beta: string[] = [];
  async function write(
    owner: Session,
    name: string,
    requestId: string,
    titles: string[],
  ) {
    const title = `${name} ${requestId}`;
    titles.push(title);
    const expected = [...titles].sort();
    const response = await owner.read("create", draft(title, requestId));
    expect(response.code).toBe(owner.code);
    expect(response.items.map((row) => row.title).sort()).toEqual(expected);
  }
  for (let wave = 0; wave < 2; wave++) {
    const writes = [];
    for (let i = 0; i < 5; i++) {
      const requestId = `wave-${wave}-item-${i}`;
      writes.push(
        write(a, "Alpha", requestId, alpha),
        write(b, "Beta", requestId, beta),
      );
    }
    await Promise.all(writes);
  }
  const [left, right] = await Promise.all([a.read(), b.read()]);
  expect(left.items.map((row) => row.title).sort()).toEqual(alpha.sort());
  expect(right.items.map((row) => row.title).sort()).toEqual(beta.sort());
  await expect(b.call("verify", cursor(left.items[0]))).rejects.toThrow(
    "NOT_FOUND",
  );
  await expect(a.call("verify", cursor(right.items[0]))).rejects.toThrow(
    "NOT_FOUND",
  );
});
