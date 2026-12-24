import { assertPublicText } from "./privacy.js";

export type Sample = {
  source: "ticket" | "sop";
  rows: (
    | { id: string; title: string; version: number; withdrawn?: never }
    | { id: string; version: number; withdrawn: true; title?: never }
  )[];
};
export type ImportStats = {
  added: number;
  updated: number;
  unchanged: number;
  older: number;
};

export type FeedRow = {
  source: Sample["source"];
  id: string;
  version: number;
  withdrawn: boolean;
  outcome: keyof ImportStats;
  storedVersion: number;
  storedWithdrawn: boolean;
};

function invalid(): never {
  throw Error("INVALID_INPUT");
}
function shape(
  obj: unknown,
  fields: string[],
): asserts obj is Record<string, unknown> {
  if (
    !obj ||
    typeof obj !== "object" ||
    Array.isArray(obj) ||
    Object.keys(obj).length !== fields.length ||
    !fields.every((k) => Object.hasOwn(obj, k))
  )
    invalid();
}

// This format is deliberately limited to synthetic test feeds.
export function parseSample(value: unknown): Sample {
  shape(value, ["source", "rows"]);
  const { source, rows } = value;
  if (
    (source !== "ticket" && source !== "sop") ||
    !Array.isArray(rows) ||
    !rows.length ||
    rows.length > 20
  )
    invalid();
  if (new TextEncoder().encode(JSON.stringify(value)).byteLength > 12288)
    invalid();
  const seen = new Set<string>();
  const pattern =
    source === "ticket" ? /^DEMO-T-[0-9]{3}$/ : /^DEMO-S-[0-9]{3}$/;
  return {
    source,
    rows: rows.map((row) => {
      const withdrawn = row?.withdrawn === true;
      shape(row, ["id", withdrawn ? "withdrawn" : "title", "version"]);
      const { id, title, version } = row;
      if (
        typeof id !== "string" ||
        !pattern.test(id) ||
        seen.has(id) ||
        typeof version !== "number" ||
        !Number.isInteger(version) ||
        version < 1 ||
        version > 9999
      )
        invalid();
      seen.add(id);
      if (withdrawn) return { id, version, withdrawn: true as const };
      if (
        typeof title !== "string" ||
        title.length > 100 ||
        title.trim() !== title ||
        !/^Demo [\p{L}\p{N}][\p{L}\p{M}\p{N} .,'()–_-]*$/u.test(title) ||
        /\d{7}/.test(title)
      )
        invalid();
      assertPublicText(title);
      return { id, title: title.normalize("NFC"), version };
    }),
  };
}
