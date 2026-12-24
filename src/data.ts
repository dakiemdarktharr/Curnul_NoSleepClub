import { events, people, type Person } from "./engine";
export const team: Record<Person, [string, string, string]> = {
  An: ["Minh An", "MA", "#c4e4fa"],
  Bình: ["Gia Bình", "GB", "#ffdeb3"],
  Chi: ["Lan Chi", "LC", "#dfd3ff"],
  Duy: ["Quốc Duy", "QD", "#bcebd9"],
  Hà: ["Thu Hà", "TH", "#ffcdd5"],
};
export const topics = [
  [
    "Updated transaction approval thresholds",
    "Cập nhật ngưỡng duyệt giao dịch",
  ],
  ["Validated overnight settlement batch", "Kiểm tra lô quyết toán qua đêm"],
  ["Resolved duplicate transfer entries", "Xử lý bút toán chuyển khoản trùng"],
  ["Reviewed exception handling policy", "Rà soát quy trình xử lý ngoại lệ"],
  ["Mapped reconciliation dependencies", "Lập bảng phụ thuộc đối soát"],
  ["Revised month-end audit checklist", "Sửa danh mục kiểm tra cuối tháng"],
  ["Documented escalation handoff", "Ghi nhận bàn giao xử lý sự cố"],
  ["Checked card payment reversals", "Kiểm tra hoàn trả giao dịch thẻ"],
  ["Matched ledger and bank statements", "Đối chiếu sổ cái và sao kê"],
  ["Reviewed high-value payment controls", "Rà soát kiểm soát giao dịch lớn"],
  [
    "Tested settlement recovery procedure",
    "Thử quy trình khôi phục quyết toán",
  ],
  ["Updated shift coverage rules", "Sửa quy tắc phân công theo ca"],
];
export const streams = [
  ["Reconciliation", "Đối soát"],
  ["Payments", "Thanh toán"],
  ["Risk controls", "Kiểm soát rủi ro"],
  ["Operations", "Vận hành"],
];
export const roles = [
  ["Author", "Người viết"],
  ["Reviewer", "Người rà soát"],
  ["Tester", "Kiểm thử"],
  ["Reporter", "Người phát hiện"],
  ["Approver", "Người duyệt"],
];
export type State =
  "personal" | "verified" | "pending" | "changes" | "declined";
export type Row = {
  id: string;
  day: string;
  person: Person;
  topic: number;
  stream: number;
  role: number;
  state: State;
  title?: string;
  note?: string;
  reviewer?: string;
  assignedTo?: Person;
  source?: string;
};
export const days = Array.from({ length: 365 }, (_, i) =>
  new Date(Date.UTC(2026, 0, i + 1)).toISOString().slice(0, 10),
);
export const today = "2026-12-24";
function generate() {
  let seed = 1541;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const data: Row[] = [];
  days.forEach((day, i) => {
    if (day >= today) return;
    const week = Math.floor((i + 3) / 7);
    const weekend = (i + 3) % 7 > 4;
    const n = weekend
      ? random() > 0.76
        ? 1
        : 0
      : random() < 0.12
        ? 0
        : Math.ceil(random() * (week % 9 < 3 ? 4 : 8));
    for (let j = 0; j < n; j++) {
      const topic = (i * 3 + j * 5) % topics.length;
      data.push({
        id: "OP-" + (1000 + data.length),
        person: people[Math.floor(random() * 5)],
        day,
        stream: topic % 4,
        role: Math.floor(random() * 4),
        topic,
        state: "verified",
      });
    }
  });
  for (const e of events)
    data.push({
      id: e.id,
      day: e.day,
      person: e.person,
      topic: 4,
      role: ["write", "review", "test", "detect", "approve"].indexOf(e.role),
      stream: 0,
      state: "verified",
      source: "OUT-01",
    });
  for (let j = 5; j >= 0; j--)
    data.push({
      id: "RC-" + (406 - j),
      day: today,
      topic: j,
      role: [0, 2, 3, 1, 0, 1][j],
      person: people[[1, 2, 0, 3, 4, 2][j]],
      stream: j % 4,
      state: [0, 2, 3].includes(j) ? "pending" : "verified",
    });
  return data.reverse().sort((a, b) => b.day.localeCompare(a.day));
}
export const base = generate();
export type Saved = { added: Row[]; patch: Record<string, Partial<Row>> };
export const blank: Saved = { added: [], patch: {} };
export const storageKey = "curnul.demo.v1";
export function readSaved(): Saved {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) || "null");
    if (
      value &&
      Array.isArray(value.added) &&
      value.patch &&
      typeof value.patch === "object" &&
      !Array.isArray(value.patch)
    ) {
      const valid = (r: Row) =>
        r &&
        typeof r.id === "string" &&
        people.includes(r.person) &&
        days.includes(r.day) &&
        (r.assignedTo === undefined ||
          (people.includes(r.assignedTo) && r.assignedTo !== r.person)) &&
        Number.isInteger(r.role) &&
        roles[r.role] &&
        Number.isInteger(r.stream) &&
        streams[r.stream] &&
        Number.isInteger(r.topic) &&
        topics[r.topic] &&
        ["pending", "changes", "verified", "declined"].includes(r.state) &&
        [r.note, r.reviewer, r.title, r.source].every(
          (x) => x === undefined || typeof x === "string",
        );
      const all: Row[] = [...value.added, ...base];
      if (all.every((r) => valid(r) && valid({ ...r, ...value.patch[r.id] })))
        return value;
    }
  } catch {
    /* Storage may be disabled. */
  }
  return blank;
}
export function makeCalendar(rows: Row[]) {
  const buckets = new Map<string, Set<string>>();
  for (const r of rows) {
    const ids = buckets.get(r.day) ?? new Set<string>();
    ids.add(r.source ?? r.id);
    buckets.set(r.day, ids);
  }
  return days.map((day) => ({ day, count: buckets.get(day)?.size ?? 0 }));
}
