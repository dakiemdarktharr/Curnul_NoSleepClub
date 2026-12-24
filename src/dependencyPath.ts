import type { Dependency } from "../shared/session";
import type { Item } from "../shared/work";

type Step = { next: string; terminal: string; distance: number };

export function dependencyIndex(
  rows: ReadonlyMap<string, Dependency>,
  items: ReadonlyMap<string, Item>,
): ReadonlyMap<string, Step> {
  const dependents = new Map<string, string[]>();
  const queue: string[] = [];
  for (const [id, item] of items) {
    if (item.state !== "pending") continue;
    const row = rows.get(id);
    // The owner snapshot omits leaves, but hides requires on incomplete rows.
    if (!row) {
      queue.push(id);
      continue;
    }
    if (row.missing || !row.requires) continue;
    if (!row.blocked) {
      if (row.requires.every((key) => items.get(key)?.state === "verified"))
        queue.push(id);
      continue;
    }
    for (const key of row.requires) {
      if (items.get(key)?.state !== "pending") continue;
      if (!dependents.has(key)) dependents.set(key, []);
      dependents.get(key)!.push(id);
    }
  }

  // All equal-distance candidates arrive before the next layer is expanded.
  const index = new Map<string, Step>();
  for (const next of queue) {
    const step = index.get(next);
    const terminal = step?.terminal ?? next;
    const distance = (step?.distance ?? 0) + 1;
    for (const id of dependents.get(next) ?? []) {
      const known = index.get(id);
      if (!known) queue.push(id);
      else if (known.distance !== distance || known.next <= next) continue;
      index.set(id, { next, terminal, distance });
    }
  }
  return index;
}

export function dependencyPath(
  id: string,
  rows: ReadonlyMap<string, Dependency>,
  items: ReadonlyMap<string, Item>,
  index = dependencyIndex(rows, items),
): string[] | undefined {
  const path = [id];
  let step = index.get(id);
  while (step) {
    path.push(step.next);
    step = index.get(step.next);
  }
  return path.length > 1 ? path : undefined;
}
