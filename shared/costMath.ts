import type { CostScenario, CostSide } from "./costScenario.js";

export type CostResult = {
  known: number;
  total: number | null;
  perCase: number | null;
  committed: number | null;
  labor: number | null;
};

// All figures use one 90-day window. Outstanding contractual obligations
// belong to the commitment comparison only, never the per-case cost.
function calculate(
  side: CostSide,
  cases: number | null,
  hourly: number | null,
) {
  const fees = [side.license, side.setup, side.operations, side.api];
  const hours = [side.reviewHours, side.correctionHours, side.maintenanceHours];
  const sum = (values: (number | null)[]) =>
    values.reduce<number>((n, v) => n + (v ?? 0), 0);
  const fixed = fees.includes(null) ? null : sum(fees);
  const knownLabor = hourly === null ? 0 : hourly * sum(hours);
  const labor = hours.includes(null) || hourly === null ? null : knownLabor;
  const total = fixed === null || labor === null ? null : fixed + labor;
  const result: CostResult = {
    known: sum(fees) + knownLabor,
    labor,
    total,
    perCase:
      total !== null && cases !== null && cases > 0 ? total / cases : null,
    committed:
      total === null || side.remaining === null ? null : total + side.remaining,
  };
  return { fixed, result };
}

export function compareCosts({
  cases,
  hourly,
  curnul,
  combined,
}: CostScenario) {
  const a = calculate(curnul, cases, hourly);
  const b = calculate(combined, cases, hourly);
  const diff = (x: number | null, y: number | null) =>
    x === null || y === null ? null : y - x;
  const extra = diff(b.fixed, a.fixed);
  return {
    curnul: a.result,
    combined: b.result,
    difference: diff(a.result.total, b.result.total),
    committedDifference: diff(a.result.committed, b.result.committed),
    breakEvenHours:
      extra !== null && hourly !== null && hourly > 0
        ? Math.max(0, extra) / hourly
        : null,
  };
}
