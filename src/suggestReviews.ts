import type { Item } from "../shared/work";

type Proposal = { item: Item; reviewer: string; experience: number };
type Match = { covered: number; links: Proposal[] };

// One simultaneous 30-minute window. A bit represents a selected item.
// Keep the best matching for every subset after each candidate. Iterating
// downwards ensures a reviewer cannot be used twice. At most 2^12 states.
export function suggestReviews(
  items: Item[],
  candidates: string[],
  eligible: (item: Item, id: string) => boolean,
  busy: string[],
  history: Item[],
): Proposal[] {
  if (
    !items.length ||
    items.length > 12 ||
    new Set(items.map((i) => i.id)).size !== items.length ||
    items.some((i) => i.state !== "pending" || i.assignedReviewer)
  )
    return [];
  const states: (Match | undefined)[] = Array(1 << items.length);
  let best: Match = { covered: 0, links: [] };
  states[0] = best;
  const reviewers = [...new Set(candidates)]
    .filter((id) => id && !busy.includes(id))
    .sort();
  for (const reviewer of reviewers) {
    const edges = items.flatMap((item, index) => {
      if (
        item.authorId === reviewer ||
        item.appeal?.priorReviewerId === reviewer ||
        !eligible(item, reviewer)
      )
        return [];
      const experience = history.filter(
        (h) =>
          h.state === "verified" &&
          h.authorId === reviewer &&
          h.projectId === item.projectId &&
          h.role === item.role,
      ).length;
      return [{ bit: 1 << index, link: { item, reviewer, experience } }];
    });
    for (let mask = states.length - 1; mask >= 0; mask--) {
      const current = states[mask];
      if (!current) continue;
      for (const { bit, link } of edges) {
        if (mask & bit) continue;
        const next = mask | bit;
        // Count evidence-backed matches once. Volume is not a productivity score.
        const covered = current.covered + Number(link.experience > 0);
        if ((states[next]?.covered ?? -1) >= covered) continue;
        const match = { covered, links: [...current.links, link] };
        states[next] = match;
        if (
          match.links.length > best.links.length ||
          (match.links.length === best.links.length && covered > best.covered)
        )
          best = match;
      }
    }
  }
  return best.links.sort(
    (a, b) => items.indexOf(a.item) - items.indexOf(b.item),
  );
}
