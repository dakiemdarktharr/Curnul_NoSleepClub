import { expect, test } from "vitest";
import { activitySummary } from "../src/activitySummary";
import type { ActivityEvent } from "../shared/session";

function row(day: string, outcome: string, verified = false): ActivityEvent {
  return {
    day,
    outcome,
    at: day + "T15:00:00Z",
    role: "test",
    itemId: outcome,
    action: "create",
    performed: true,
    title: "Synthetic",
    verified,
  };
}

test("Private activity deduplicates within each calendar period and keeps all daily events", () => {
  const events = [
    row("2024-02-29", "a", true),
    row("2024-02-01", "a"),
    row("2024-03-12", "a"),
    row("2024-03-12", "a"),
    row("2024-03-12", "b", true),
    row("2024-03-19", "b"),
    row("2023-12-31", "c", true),
    row("2025-01-01", "d"),
  ];
  const all = activitySummary(events, 2024, false);
  expect(all.total).toBe(2);
  expect(all.byDay.size).toBe(4);
  expect(all.byDay.get("2024-03-12")?.rows).toHaveLength(3);
  expect(all.byDay.get("2024-03-12")?.outcomes.size).toBe(2);
  expect(all.periods).toHaveLength(12);
  expect(all.periods.slice(0, 3)).toEqual([
    { count: 0, date: "2024-01-01" },
    { count: 1, date: "2024-02-29" },
    { count: 2, date: "2024-03-19" },
  ]);
  const filtered = activitySummary(events, 2024, true);
  expect(filtered.total).toBe(2);
  expect(filtered.last).toBe("2024-03-12");
  expect(filtered.periods[2]).toEqual({ count: 1, date: "2024-03-12" });
  expect(filtered.byDay.size).toBe(2);
  expect(filtered.byDay.get("2024-03-12")?.rows).toEqual([events[4]]);
});
test("Changing scope discards previous response tokens and month links", () => {
  const initial = activitySummary([row("2026-12-30", "o1")], 2026, false);
  expect(initial.last).toBe("2026-12-30");
  const refreshed = activitySummary([row("2026-10-12", "o1")], 2026, false);
  expect(refreshed.periods[11]).toEqual({ count: 0, date: "2026-12-01" });
  expect(refreshed.byDay.has(initial.last)).toBe(false);
  expect(activitySummary([], 2026, false).total).toBe(0);
});
