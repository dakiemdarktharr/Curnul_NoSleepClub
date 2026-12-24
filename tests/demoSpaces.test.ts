import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { base, storageKey } from "../src/data";
import {
  addDemoRow,
  demoRows,
  demoTitle,
  myRows,
  resetDemoSpace,
  spaces,
} from "../src/demoSpaces";

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

it("keeps projects personal and limits group credit and review to members", () => {
  expect(spaces.map((s) => s.id)).toEqual([
    "folio",
    "atlas",
    "studio",
    "club",
    "company",
  ]);
  for (const space of spaces.slice(0, 4)) {
    const rows = demoRows(space.id);
    expect(new Set(rows.map((r) => r.day)).size).toBeGreaterThanOrEqual(
      space.kind === "project" ? 12 : 20,
    );
    expect(
      rows.every((r) => r.day?.startsWith("2026-") && r.day <= "2026-12-24"),
    ).toBe(true);
    expect(new Set(rows.map((r) => r.person))).toEqual(new Set(space.members));
    expect(new Set(rows.map((r) => r.state))).toEqual(
      new Set(
        space.kind === "project" ? ["personal"] : ["verified", "pending"],
      ),
    );
    if (space.kind === "project") expect(space.members).toEqual(["Bình"]);
    for (const row of rows) {
      expect(demoTitle(row, true)).not.toBe(demoTitle(row, false));
      if (row.state === "verified") {
        expect(space.members).toContain(row.reviewer);
        expect(row.reviewer).not.toBe(row.person);
      }
    }
  }
});

it("saves only in the chosen scope, then resets it independently", () => {
  const original = demoRows("folio");
  expect(addDemoRow("folio", "  New layout  ", 0)).toBe(true);
  expect(addDemoRow("studio", "Tested palette", 2)).toBe(true);
  expect(demoRows("folio")[0]).toMatchObject({
    title: "New layout",
    state: "personal",
    person: "Bình",
  });
  expect(demoRows("atlas").some((r) => r.title === "New layout")).toBe(false);
  resetDemoSpace("folio");
  expect(demoRows("folio")).toEqual(original);
  expect(demoRows("studio")[0]).toMatchObject({
    title: "Tested palette",
    role: 2,
    state: "pending",
    person: "Bình",
  });
});

it("honors company patches and excludes other people and declined work from the personal view", () => {
  expect(demoRows("company")).toEqual(base);
  const declined = base.find((r) => r.person === "Bình")!;
  store.set(
    storageKey,
    JSON.stringify({
      added: [],
      patch: { [declined.id]: { state: "declined" } },
    }),
  );
  expect(addDemoRow("company", "Other", 0)).toBe(false);
  resetDemoSpace("company");
  expect(demoRows("company").find((r) => r.id === declined.id)?.state).toBe(
    "declined",
  );
  const outcome = demoRows("company").find((r) => r.source === "OUT-01")!;
  expect(demoTitle(outcome, true)).toBe("Đối soát ngoại lệ");
  const mine = myRows();
  expect(mine.every((r) => r.person === "Bình" && r.state !== "declined")).toBe(
    true,
  );
  expect(mine.map((r) => r.id)).not.toContain(declined.id);
  expect(new Set(mine.map((r) => r.id)).size).toBe(mine.length);
  const sources = new Set<string>();
  for (const { id } of spaces) {
    const rows = demoRows(id).filter(
      (r) => r.person === "Bình" && r.state !== "declined",
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(mine).toEqual(expect.arrayContaining(rows));
    for (const key of new Set(rows.map((r) => r.source ?? r.id))) {
      expect(sources.has(key)).toBe(false);
      sources.add(key);
    }
  }
});

it("blocks invalid or sensitive submissions before writing", () => {
  for (const title of [
    " ",
    "a".repeat(91),
    "QA@test.invalid",
    "mật khẩu",
    "1234567",
  ])
    expect(addDemoRow("club", title, 0)).toBe(false);
  for (const role of [-1, 5, 1.5])
    expect(addDemoRow("club", "New topic", role)).toBe(false);
  expect(store.size).toBe(0);
});

it("ignores corrupt storage and never accepts a forged approval", () => {
  const original = demoRows("club");
  expect(addDemoRow("club", "New topic", 0)).toBe(true);
  const [key] = store.keys();
  for (const raw of [
    "{",
    "null",
    "{}",
    "[null]",
    '[{"title":"user@test.invalid","role":0}]',
  ]) {
    store.set(key, raw);
    expect(demoRows("club")).toEqual(original);
  }
  store.set(
    key,
    JSON.stringify([
      { title: "New topic", role: 0, state: "verified", person: "An" },
    ]),
  );
  expect(
    demoRows("club")
      .filter((r) => r.title === "New topic")
      .every((r) => r.state === "pending" && r.person === "Bình"),
  ).toBe(true);
  vi.stubGlobal("localStorage", undefined);
  expect(addDemoRow("club", "New topic", 0)).toBe(false);
  expect(demoRows("club")).toEqual(original);
  resetDemoSpace("club");
});
