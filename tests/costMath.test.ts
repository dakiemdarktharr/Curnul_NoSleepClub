import { expect, it } from "vitest";
import { compareCosts } from "../shared/costMath";
import { costFields, type CostScenario } from "../shared/costScenario";
function scenario(): CostScenario {
  const common = {
    license: 0,
    setup: 0,
    operations: 0,
    api: 0,
    reviewHours: 0,
    correctionHours: 0,
    maintenanceHours: 0,
    remaining: 0,
  };
  return {
    cases: 120,
    hourly: 150000,
    curnul: { ...common, license: 18000000, remaining: 54000000 },
    combined: { ...common, reviewHours: 120 },
  };
}
it("uses a single 90-day volume, separates cancellation exposure and reconciles 40 h/month", () => {
  const result = compareCosts(scenario());
  expect(result.curnul).toEqual({
    known: 18000000,
    total: 18000000,
    perCase: 150000,
    committed: 72000000,
    labor: 0,
  });
  expect(result.combined.labor).toBe(18000000);
  expect(result.breakEvenHours).toBe(120);
  expect(result.difference).toBe(0);
  expect(result.committedDifference).toBe(-54000000);
});
it("never treats a missing 90-day input as a confirmed zero", () => {
  for (const key of costFields) {
    const s = scenario();
    s.curnul[key] = null;
    const r = compareCosts(s);
    expect(r.difference).toBe(key === "remaining" ? 0 : null);
    expect(r.committedDifference).toBeNull();
  }
  const s = scenario();
  s.hourly = null;
  expect(compareCosts(s)).toMatchObject({
    breakEvenHours: null,
    difference: null,
    combined: { labor: null, total: null },
  });
  s.hourly = 150000;
  s.cases = null;
  expect(compareCosts(s).curnul.perCase).toBeNull();
});
it("includes manual corrections and maintenance, ignores unknown terms in the 90-day comparison only", () => {
  const s = scenario();
  Object.assign(s.combined, {
    api: 300000,
    setup: 500000,
    operations: 200000,
    correctionHours: 2,
    maintenanceHours: 1,
    remaining: null,
  });
  expect(compareCosts(s)).toMatchObject({
    difference: 1450000,
    committedDifference: null,
    combined: { labor: 18450000 },
  });
  s.curnul.license = 0;
  expect(compareCosts(s).breakEvenHours).toBe(0);
});
