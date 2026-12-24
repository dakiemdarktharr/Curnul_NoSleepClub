import { expect, it } from "vitest";
import type { Item } from "../shared/work";
import { searchReviews } from "../src/suggestReviews";

// Each cell is an independently specified edge: null forbids the pairing,
// zero is eligible without evidence, positive values count relevant records.
type Matrix = (number | null)[][];
type Score = [assigned: number, supported: number];
function optimum(matrix: Matrix): Score {
  let best: Score = [0, 0];
  const used = new Set<number>();
  function enumerate(row: number, supported: number) {
    if (row === matrix.length) {
      if (used.size > best[0] || (used.size === best[0] && supported > best[1]))
        best = [used.size, supported];
      return;
    }
    enumerate(row + 1, supported); // Leaving this item uncovered is allowed.
    matrix[row].forEach((n, reviewer) => {
      if (n === null || used.has(reviewer)) return;
      used.add(reviewer);
      enumerate(row + 1, supported + Number(n > 0));
      used.delete(reviewer);
    });
  }
  enumerate(0, 0);
  return best;
}

function task(id: string, extra: Partial<Item> = {}): Item {
  return {
    id,
    authorId: "author",
    author: "Sample",
    title: "Sample record",
    role: "test",
    projectId: id,
    state: "pending",
    version: 1,
    history: [],
    reviewer: "",
    source: "Demo",
    evidence: "Synthetic",
    confirmed: false,
    granted: false,
    shared: false,
    note: "",
    updated: "2026-01-01T00:00:00Z",
    ...extra,
  };
}

function fixture(matrix: Matrix) {
  const items = matrix.map((_, i) => task("item" + i));
  const candidates = matrix[0].map((_, i) => "reviewer" + i);
  const history: Item[] = [];
  matrix.forEach((row, i) =>
    row.forEach((n, j) => {
      for (let k = 0; k < (n ?? 0); k++)
        history.push(
          task("history" + history.length, {
            authorId: candidates[j],
            projectId: items[i].projectId,
            state: "verified",
          }),
        );
    }),
  );
  const eligible = (item: Item, reviewer: string) =>
    matrix[items.indexOf(item)][candidates.indexOf(reviewer)] !== null;
  return { items, candidates, history, eligible };
}

function check(matrix: Matrix, budget: number, expected: Score) {
  const { items, candidates, eligible, history } = fixture(matrix);
  const result = searchReviews(
    items,
    candidates,
    eligible,
    [],
    history,
    budget,
  );
  const { links, examined, complete } = result;
  expect(
    Number.isSafeInteger(examined) && examined >= 0 && examined <= budget,
  ).toBe(true);
  expect(new Set(links.map((link) => link.item.id)).size).toBe(links.length);
  expect(new Set(links.map((link) => link.reviewer)).size).toBe(links.length);
  for (const { item, reviewer, experience } of links) {
    const cell =
      matrix[items.findIndex((i) => i.id === item.id)]?.[
        candidates.indexOf(reviewer)
      ];
    expect(cell != null && cell === experience).toBe(true);
  }
  const score: Score = [
    links.length,
    links.filter((link) => link.experience > 0).length,
  ];
  if (complete) expect(score).toEqual(expected);
  return result;
}

it("agrees with enumeration across all 729 two-item, three-reviewer eligibility and evidence matrices", () => {
  for (let code = 0; code < 3 ** 6; code++) {
    const matrix = Array.from({ length: 2 }, (_, i) =>
      Array.from(
        { length: 3 },
        (_, j) => [null, 0, 1][Math.floor(code / 3 ** (3 * i + j)) % 3],
      ),
    );
    expect(check(matrix, 10000, optimum(matrix)).complete).toBe(true);
  }
});

it("keeps interrupted snapshots valid and only reports completion with the optimal coverage and support", () => {
  for (const matrix of [
    // A high-volume edge can displace a needed reviewer.
    [
      [9, 0, null],
      [0, null, null],
      [null, 1, 0],
    ],
    // The most records on one edge do not beat more supported matches.
    [
      [12, 1, 0],
      [1, 0, 0],
      [0, 0, 1],
    ],
    // A genuine shortage, even though every item has eligible reviewers.
    [
      [1, 0, null],
      [1, 1, null],
      [0, 1, null],
    ],
    [
      [0, 0, 1, 0],
      [0, 0, 0, 1],
      [1, 0, 0, 0],
      [0, 1, 0, 0],
    ],
  ]) {
    const target = optimum(matrix);
    const full = check(matrix, 10000, target);
    expect(full.complete).toBe(true);
    expect(full.examined).toBeGreaterThan(0);
    const interrupted = check(matrix, 1, target);
    expect(interrupted.complete).toBe(false);
    expect(interrupted.examined).toBe(1);
    expect(interrupted.links).toHaveLength(1);
    for (let budget = 2; budget < full.examined; budget++)
      check(matrix, budget, target);
    // Spending the very last permitted transition need not mean truncation.
    expect(check(matrix, full.examined, target).complete).toBe(true);
  }
});

it("keeps feasible snapshots distinct from proof of optimal support", () => {
  const matrix = [[0, 0, 1]];
  const target = optimum(matrix);
  const partial = check(matrix, 1, target);
  expect(partial.links).toHaveLength(1);
  expect(partial.complete).toBe(false);
  expect(check(matrix, 100, target).complete).toBe(true);
});

it("distinguishes a limited search from a proven absence of eligible replacements", () => {
  const item = task("appeal", {
    appeal: { priorReviewerId: "original", reason: "procedure" },
  });
  const unavailable = ["author", "original", "busy", "outside"];
  const eligible = (_: Item, id: string) => id !== "outside";
  const history = [
    task("verified", {
      state: "verified",
      authorId: "valid",
      projectId: item.projectId,
    }),
    task("other project", { state: "verified", authorId: "valid" }),
    task("other role", {
      state: "verified",
      authorId: "valid",
      projectId: item.projectId,
      role: "approve",
    }),
    task("pending", { authorId: "valid", projectId: item.projectId }),
  ];
  function search(candidates: string[], budget: number) {
    return searchReviews(
      [item],
      candidates,
      eligible,
      ["busy"],
      history,
      budget,
    );
  }
  const impossible = search(unavailable, 100);
  expect(impossible.complete).toBe(true);
  expect(impossible.links).toEqual([]);
  const possible = [...unavailable, "valid", "valid"];
  expect(search([...possible, ""], 100).complete).toBe(false);
  for (const invalid of [-1, 0.5, Infinity, NaN])
    expect(search(possible, invalid)).toEqual({
      complete: false,
      examined: 0,
      links: [],
    });
  expect(search(possible, 0)).toEqual({
    complete: false,
    examined: 0,
    links: [],
  });
  const full = search(possible, 100);
  expect(full.complete).toBe(true);
  expect(full.links).toEqual([{ item, reviewer: "valid", experience: 1 }]);
});
