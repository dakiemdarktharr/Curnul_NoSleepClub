import type { ActivityEvent } from "../shared/session";

// Day labels come from the server in Vietnam time. Outcome tokens belong
// to this response only. Never combine snapshots or sum daily totals.
export function activitySummary(
  events: ActivityEvent[],
  year: number,
  verifiedOnly: boolean,
) {
  const byDay = new Map<
    string,
    { outcomes: Set<string>; rows: ActivityEvent[] }
  >();
  const annual = new Set<string>();
  const months = Array.from({ length: 12 }, (_, i) => ({
    outcomes: new Set<string>(),
    date: year + "-" + String(i + 1).padStart(2, "0") + "-01",
  }));
  let last = "";
  for (const event of events) {
    if (!event.day.startsWith(year + "-") || (verifiedOnly && !event.verified))
      continue;
    const month = months[Number(event.day.slice(5, 7)) - 1];
    if (!month) continue;
    const group = byDay.get(event.day) ?? {
      outcomes: new Set<string>(),
      rows: [] as ActivityEvent[],
    };
    group.outcomes.add(event.outcome);
    group.rows.push(event);
    byDay.set(event.day, group);
    annual.add(event.outcome);
    month.outcomes.add(event.outcome);
    if (month.date < event.day) month.date = event.day;
    if (last < event.day) last = event.day;
  }
  return {
    byDay,
    total: annual.size,
    last,
    periods: months.map((m) => ({ count: m.outcomes.size, date: m.date })),
  };
}
