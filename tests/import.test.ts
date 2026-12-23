import { expect, it } from "vitest";
import { parseSample } from "../shared/import";
const row = { id: "DEMO-T-001", title: "Demo Đối soát", version: 1 };
const sample = { source: "ticket", rows: [row] };
it("accepts both fictional feeds, canonicalizes Vietnamese and does not mutate input", () => {
  const input = {
    ...sample,
    rows: [{ ...row, title: row.title.normalize("NFD") }],
  };
  expect(parseSample(input)).toEqual(sample);
  expect(input.rows[0].title).not.toEqual(row.title);
  const sop = {
    source: "sop",
    rows: [{ ...row, id: "DEMO-S-999", version: 9999 }],
  };
  expect(parseSample(sop)).toEqual(sop);
});
it("rejects invalid batch structure, extra fields, duplicates and out-of-scope samples", () => {
  for (const value of [
    undefined,
    null,
    [],
    {},
    { ...sample, source: "sop" },
    { ...sample, action: "link" },
    { ...sample, rows: [] },
    { ...sample, rows: [row, row] },
    {
      source: "ticket",
      rows: Array.from({ length: 21 }, (_, i) => ({
        ...row,
        id: "DEMO-T-" + (100 + i),
      })),
    },
    ...[
      { title: "Internal" },
      { title: "Demo name@example.com" },
      { title: "Demo 0123456789" },
      { title: "Demo " + "a".repeat(96) },
      { title: "Demo " },
      { id: "T-01" },
      { version: 0 },
      { version: "1" },
      { version: 1.5 },
      { version: 10000 },
      { evidence: "x" },
    ].map((change) => ({ ...sample, rows: [{ ...row, ...change }] })),
  ])
    expect(() => parseSample(value)).toThrow("INVALID_INPUT");
});

it("requires explicit withdrawals without a title and rejects mixed versions for the same ID", () => {
  const tombstone = { id: row.id, version: 2, withdrawn: true };
  const batch = { ...sample, rows: [tombstone] };
  expect(parseSample(batch)).toEqual(batch);
  for (const bad of [
    { ...tombstone, title: row.title },
    { ...tombstone, withdrawn: false },
    { ...tombstone, withdrawn: 1 },
    { ...tombstone, id: "DEMO-S-001" },
    { ...tombstone, version: 0 },
    { ...tombstone, extra: "x" },
  ]) {
    expect(() => parseSample({ ...batch, rows: [bad] })).toThrow(
      "INVALID_INPUT",
    );
  }
  expect(() => parseSample({ ...batch, rows: [row, tombstone] })).toThrow(
    "INVALID_INPUT",
  );
});
