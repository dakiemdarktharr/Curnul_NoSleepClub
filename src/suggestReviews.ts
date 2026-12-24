import type { Item } from "../shared/work";

export type Proposal = { item: Item; reviewer: string; experience: number };
type Search = { links: Proposal[]; complete: boolean; examined: number };
type Match = {
  covered: number;
  count: number;
  step?: { previous: Match; link: Proposal };
};

function validId(id: unknown): id is string {
  return typeof id === "string" && id.length > 0 && id.trim() === id;
}

function hasScope(item: Item) {
  return (
    validId(item?.authorId) &&
    ["detect", "write", "test", "approve"].includes(item.role) &&
    (item.projectId === undefined || typeof item.projectId === "string")
  );
}

function evidenceKey(author: string, item: Item) {
  return JSON.stringify([author, item.projectId, item.role]);
}

export function suggestReviews(
  items: Item[],
  candidates: string[],
  eligible: (item: Item, id: string) => boolean,
  busy: string[],
  history: Item[],
): Proposal[] {
  return searchReviews(
    items,
    candidates,
    eligible,
    busy,
    history,
    Number.MAX_SAFE_INTEGER,
  ).links;
}

// One simultaneous 30-minute window. A bit represents a selected item.
// Keep the best matching for every subset after each candidate. Iterating
// downwards ensures a reviewer cannot be used twice. At most 2^12 states.
export function searchReviews(
  items: Item[],
  candidates: string[],
  eligible: (item: Item, id: string) => boolean,
  busy: string[],
  history: Item[],
  budget: number,
): Search {
  if (
    !Number.isSafeInteger(budget) ||
    budget < 0 ||
    !Array.isArray(items) ||
    !items.length ||
    items.length > 12 ||
    [...items].some(
      (i) =>
        !validId(i?.id) ||
        !hasScope(i) ||
        (i.appeal !== undefined && !validId(i.appeal?.priorReviewerId)) ||
        i.state !== "pending" ||
        i.assignedReviewer,
    ) ||
    new Set(items.map((i) => i?.id)).size !== items.length ||
    !Array.isArray(candidates) ||
    ![...candidates].every(validId) ||
    !Array.isArray(busy) ||
    ![...busy].every(validId) ||
    typeof eligible !== "function" ||
    !Array.isArray(history)
  )
    return { links: [], complete: false, examined: 0 };

  const verified = new Map<string, number>();
  for (const row of history) {
    if (
      !row ||
      typeof row !== "object" ||
      (row.state === "verified" && !hasScope(row))
    )
      return { links: [], complete: false, examined: 0 };
    if (row.state !== "verified") continue;
    const key = evidenceKey(row.authorId, row);
    verified.set(key, (verified.get(key) ?? 0) + 1);
  }
  const states: (Match | undefined)[] = Array(1 << items.length);
  let best: Match = { covered: 0, count: 0 };
  let examined = 0;
  function result(complete: boolean): Search {
    const links: Proposal[] = [];
    for (let node = best; node.step; node = node.step.previous)
      links.push(node.step.link);
    links.sort((a, b) => items.indexOf(a.item) - items.indexOf(b.item));
    return { links, complete, examined };
  }
  states[0] = best;
  let largest = 0;
  const occupied = new Set(busy);
  const reviewers = [...new Set(candidates)]
    .filter((id) => !occupied.has(id))
    .sort();
  for (const reviewer of reviewers) {
    const edges = items.flatMap((item, index) => {
      if (
        item.authorId === reviewer ||
        item.appeal?.priorReviewerId === reviewer ||
        item.appealExcluded === reviewer ||
        !eligible(item, reviewer)
      )
        return [];
      const experience = verified.get(evidenceKey(reviewer, item)) ?? 0;
      return [{ bit: 1 << index, link: { item, reviewer, experience } }];
    });
    if (!edges.length) continue;
    for (let mask = largest; mask >= 0; mask--) {
      const current = states[mask];
      if (!current) continue;
      for (const { bit, link } of edges) {
        if (mask & bit) continue;
        // Charge every feasible edge transition, including dominated ones.
        // Stop only when another transition actually needs a unit of budget.
        if (examined === budget) return result(false);
        examined++;
        const next = mask | bit;
        // Count evidence-backed matches once. Volume is not a productivity score.
        const covered = current.covered + Number(link.experience > 0);
        if ((states[next]?.covered ?? -1) >= covered) continue;
        const match = {
          covered,
          count: current.count + 1,
          step: { previous: current, link },
        };
        states[next] = match;
        largest = Math.max(largest, next);
        if (
          match.count > best.count ||
          (match.count === best.count && covered > best.covered)
        )
          best = match;
      }
    }
  }
  return result(true);
}
