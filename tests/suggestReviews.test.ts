import { expect, it } from "vitest";
import type { Item } from "../shared/work";
import { suggestReviews } from "../src/suggestReviews";
const task = (id: string, extra: Partial<Item> = {}): Item =>
  ({
    id,
    authorId: "author",
    role: "write",
    projectId: id,
    state: "pending",
    ...extra,
  }) as Item;
const yes = () => true;
it("maximizes assigned items for all 512 three by three eligibility matrices against enumeration", () => {
  const items = ["0", "1", "2"].map((id) => task(id));
  const people = ["a", "b", "c"];
  for (let m = 0; m < 512; m++) {
    const ok = (i: Item, r: string) =>
      !!(m & (1 << (Number(i.id) * 3 + people.indexOf(r))));
    const links = suggestReviews(items, people, ok, [], []);
    let max = 0;
    for (const a of people)
      for (const b of people)
        for (const c of people) {
          const p = [a, b, c];
          if (new Set(p).size === 3)
            max = Math.max(max, items.filter((i, j) => ok(i, p[j])).length);
        }
    expect(links.length).toBe(max);
    expect(new Set(links.map((l) => l.reviewer)).size).toBe(max);
    expect(new Set(links.map((l) => l.item.id)).size).toBe(max);
    expect(links.every((l) => ok(l.item, l.reviewer))).toBe(true);
  }
});
it("prefers more supported matches and ignores raw volume and unrelated evidence", () => {
  const items = [task("x"), task("y")];
  const verified = (projectId: string, authorId: string) =>
    task(projectId, { authorId, state: "verified" });
  const evidence = [
    ...Array.from({ length: 10 }, () => verified("x", "a")),
    verified("y", "a"),
    verified("x", "b"),
    verified("z", "b"),
    { ...verified("x", "b"), role: "test" as const },
    task("x", { authorId: "b" }),
  ];
  const links = suggestReviews(items, ["b", "a"], yes, [], evidence);
  expect(links.map((l) => [l.reviewer, l.experience])).toEqual([
    ["b", 1],
    ["a", 1],
  ]);
  expect(
    suggestReviews(
      items,
      ["b", "a"],
      (i, id) => i.id === "x" || id === "b",
      [],
      evidence,
    ).map((l) => l.reviewer),
  ).toEqual(["a", "b"]);
});
it("preserves shortages, excludes self and busy, rejects invalid sets", () => {
  const x = task("x");
  expect(
    suggestReviews([x, task("y")], ["author", "a", "a", "b"], yes, ["b"], []),
  ).toHaveLength(1);
  for (const input of [
    [x, x],
    [task("x", { assignedReviewer: "a" })],
    [task("x", { state: "verified" })],
    Array.from({ length: 13 }, (_, i) => task(String(i))),
  ])
    expect(suggestReviews(input, ["a"], yes, [], [])).toEqual([]);
});
it("covers a full simultaneous window with 50 candidates", () => {
  const items = Array.from({ length: 12 }, (_, i) => task(String(i)));
  expect(
    suggestReviews(
      items,
      Array.from({ length: 50 }, (_, i) => String(i)),
      yes,
      [],
      [],
    ),
  ).toHaveLength(12);
});

it("never suggests the original decision maker for a pending appeal", () => {
  const item = task("a", {
    appeal: { priorReviewerId: "original", reason: "role" },
  });
  expect(suggestReviews([item], ["original"], yes, [], [])).toEqual([]);
  expect(
    suggestReviews([item], ["original", "other"], yes, [], []).map(
      (v) => v.reviewer,
    ),
  ).toEqual(["other"]);
});
