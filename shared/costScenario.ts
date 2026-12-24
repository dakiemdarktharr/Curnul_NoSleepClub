export const costFields = [
  "license",
  "setup",
  "operations",
  "api",
  "reviewHours",
  "correctionHours",
  "maintenanceHours",
  "remaining",
] as const;
export type CostField = (typeof costFields)[number];
export type CostSide = Record<CostField, number | null>;
export type CostScenario = {
  cases: number | null;
  hourly: number | null;
  curnul: CostSide;
  combined: CostSide;
};
export type CostSnapshot = {
  revision: number;
  savedAt: string;
  scenario: CostScenario;
};
