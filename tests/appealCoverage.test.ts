import { expect, it } from "vitest";
import type { WorkspaceData } from "../shared/session";
import type { Item } from "../shared/work";
import { covers, effectiveEnd } from "../src/ReviewLimits";
import { appealCoverage } from "../src/appealCoverage";

const owner = { id: "boss", role: "owner" as const, name: "Owner" };
const member = { id: "writer", role: "member" as const, name: "Author" };
const reviewer = { id: "reader", role: "reviewer" as const, name: "Peer" };
const item = {
  id: "1",
  authorId: member.id,
  state: "pending",
  role: "write",
  appeal: { reason: "role", priorReviewerId: owner.id },
} as Item;
function setup() {
  return {
    actor: owner,
    members: [owner, member, reviewer],
    projects: [],
  } as unknown as WorkspaceData;
}
it("distinguishes unassigned, assigned, missing authority and owner-only coverage", () => {
  const w = setup();
  expect(appealCoverage(w, item)).toBe("available");
  expect(appealCoverage(w, { ...item, assignedReviewer: reviewer.id })).toBe(
    "assigned",
  );
  w.members.pop();
  expect(appealCoverage(w, { ...item, assignedReviewer: reviewer.id })).toBe(
    "blocked",
  );
  const conflict = {
    ...item,
    appeal: { reason: "role" as const, priorReviewerId: reviewer.id },
  };
  expect(appealCoverage(w, conflict)).toBe("owner");
  expect(
    appealCoverage(w, { ...conflict, version: 2, appealExcluded: owner.id }),
  ).toBe("blocked");
  expect(
    appealCoverage(setup(), {
      ...item,
      version: 2,
      appealExcluded: reviewer.id,
    }),
  ).toBe("blocked");
  expect(appealCoverage(w, { ...conflict, authorId: owner.id })).toBe(
    "blocked",
  );
  w.members.pop();
  expect(appealCoverage(w, item)).toBe("author");
  expect(appealCoverage({ ...w, actor: reviewer }, item)).toBe("blocked");
});
it("respects scoped reviewer membership, controlled limits and exact expiry", () => {
  const w = setup();
  const task = {
    ...item,
    projectId: "p",
    amount: 10,
    assignedReviewer: reviewer.id,
  };
  // Device clock may be ahead of the server snapshot.
  const expires = Date.now() - 60000;
  const project: WorkspaceData["projects"][number] = {
    id: "p",
    name: "Demo",
    revision: 1,
    role: "owner",
    controlled: true,
    memberIds: [member.id, reviewer.id],
    memberRoles: { writer: "member", reader: "reviewer" },
    authorities: [
      {
        uid: reviewer.id,
        role: "write",
        limit: 10,
        expires,
        checkedAt: expires - 3600000,
        maxAgeHours: 2,
      },
    ],
  };
  w.projects.push(project);
  expect(appealCoverage(w, task, expires - 1)).toBe("assigned");
  expect(appealCoverage(w, task, expires)).toBe("blocked");
  expect(appealCoverage(w, { ...task, amount: 11 })).toBe("blocked");
  expect(
    appealCoverage(w, {
      ...task,
      appeal: { reason: "role", priorReviewerId: reviewer.id },
    }),
  ).toBe("blocked");
  project.memberRoles!.reader = "member";
  expect(appealCoverage(w, task)).toBe("blocked");
  project.memberRoles!.writer = "viewer";
  expect(appealCoverage(w, task)).toBe("author");
});

it("excludes suspended sign-ins from assigned and available appeal coverage", () => {
  const w = setup();
  w.suspendedReviewerIds = [reviewer.id];
  const assigned = { ...item, assignedReviewer: reviewer.id };
  expect(appealCoverage(w, item)).toBe("blocked");
  expect(appealCoverage(w, assigned)).toBe("blocked");
  w.members.push({ ...reviewer, id: "backup" });
  expect(appealCoverage(w, assigned)).toBe("available");
});

it("blocks stale, future and legacy checks independently of the nominal limit", () => {
  const w = setup();
  const now = Date.now();
  const task = { ...item, projectId: "caps", amount: 100 };
  const grant = {
    uid: reviewer.id,
    role: task.role,
    limit: 100,
    expires: now + 86400000,
    checkedAt: now,
    maxAgeHours: 1,
  };
  const end = now + 3600000;
  const project: WorkspaceData["projects"][number] = {
    id: "caps",
    name: "Demo",
    role: "owner",
    revision: 1,
    controlled: true,
    memberIds: [member.id, reviewer.id],
    memberRoles: { writer: "member", reader: "reviewer" },
    authorities: [grant],
  };
  w.projects.push(project);
  expect(covers(project, task, reviewer.id, end, now)).toBe(true);
  expect(covers(project, task, reviewer.id, end + 1, now)).toBe(false);
  expect(appealCoverage(w, task, end - 1)).toBe("available");
  expect(appealCoverage(w, task, end)).toBe("blocked");
  expect(effectiveEnd(grant, now - 1)).toBe(0);
  for (const missing of [
    { checkedAt: undefined },
    { maxAgeHours: undefined },
    { maxAgeHours: 0 },
    { maxAgeHours: 8761 },
  ]) {
    project.authorities = [{ ...grant, ...missing }];
    expect(appealCoverage(w, task, now)).toBe("blocked");
  }
});
