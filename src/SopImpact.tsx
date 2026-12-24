import { useEffect, useState } from "react";
import type { WorkspaceData } from "../shared/session";
import { money, hasAmount, effectiveEnd } from "./ReviewLimits";
import "./sopImpact.css";

type Queue = NonNullable<WorkspaceData["projects"][number]["sopQueue"]>;
type Rule = { op: string; value: string };
function required(amount: number | null, rule: Rule) {
  if (!hasAmount(amount ?? undefined) || amount === null) return null;
  return (
    rule.op === "≥" ? amount >= Number(rule.value) : amount > Number(rule.value)
  )
    ? 2
    : 1;
}
export function SopImpact({
  queue,
  authorities,
  clockOffset,
  items,
  vi,
  now,
}: {
  queue: Queue;
  authorities: WorkspaceData["projects"][number]["authorities"];
  clockOffset: number;
  items: WorkspaceData["items"];
  vi: boolean;
  now: number;
}) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const deadline = (authorities ?? []).reduce((min, a) => {
    const end = effectiveEnd(a, now);
    return end > now ? Math.min(min, end) : min;
  }, Infinity);
  const [tick, update] = useState(0);
  const stale = Date.now() + clockOffset >= deadline;
  useEffect(() => {
    const ms = deadline - Date.now() - clockOffset;
    if (!Number.isFinite(ms) || stale) return;
    const timer = window.setTimeout(
      () => update((n) => n + 1),
      Math.min(ms + 1, 2_000_000_000),
    );
    return () => window.clearTimeout(timer);
  }, [deadline, clockOffset, tick, stale]);
  const [before, setBefore] = useState({ op: "≥", value: "50000000" });
  const [after, setAfter] = useState({ op: ">", value: "50000000" });
  const [filter, choose] = useState(-1);
  const valid = [before, after].every(
    (r) => /^[1-9][0-9]*$/.test(r.value) && hasAmount(Number(r.value)),
  );
  const titles = new Map(items.map((i) => [i.id, i.title]));
  const rows = queue.map(({ id, amount, eligible }) => {
    const a = required(amount, before),
      b = required(amount, after);
    const group = a === null || b === null ? 3 : b > a ? 0 : b < a ? 1 : 2;
    const short = b !== null && eligible !== null && eligible < b;
    return { id, amount, eligible, a, b, group, short };
  });
  const labels = [
    t("Add reviewer", "Thêm người"),
    t("Remove second", "Bớt người"),
    t("Unchanged", "Giữ nguyên"),
    t("No amount", "Thiếu số tiền"),
    t("Short after", "Thiếu sau đổi"),
  ];
  const match = (row: (typeof rows)[number], i: number) =>
    i === 4 ? row.short : row.group === i;
  const counts = labels.map(
    (_, i) => rows.filter((row) => match(row, i)).length,
  );
  const selected = rows.filter((row) => filter === -1 || match(row, filter));
  function input(label: string, r: Rule, set: (rule: Rule) => void) {
    return (
      <div>
        <strong>{label} · VND</strong>
        <div className="sop-field">
          <select
            aria-label={label + t(" operator", " phép so sánh")}
            value={r.op}
            onChange={(e) => set({ ...r, op: e.target.value })}
          >
            <option>≥</option>
            <option>{">"}</option>
          </select>
          <input
            inputMode="numeric"
            aria-label={label + " VND"}
            value={r.value}
            onChange={(e) => set({ ...r, value: e.target.value })}
          />
        </div>
      </div>
    );
  }
  return (
    <details className="sop">
      <summary>
        {t("SOP simulation", "Mô phỏng SOP")} · {queue.length}{" "}
        {t("pending", "đang chờ")}
      </summary>
      <div className="sop-inner">
        <div className="sop-head">
          <strong>{t("Second reviewer", "Người duyệt thứ hai")}</strong>
          <time dateTime={new Date(now).toISOString()}>
            {t("Snapshot", "Dữ liệu lúc")} ·{" "}
            {new Date(now).toLocaleString(vi ? "vi-VN" : "en-GB")}
          </time>
        </div>
        <div className="sop-rules">
          {input(t("Before", "Trước"), before, setBefore)}
          {input(t("After", "Sau"), after, setAfter)}
        </div>
        {stale ? (
          <div role="alert">
            {t(
              "Review limit expired. Select Refresh.",
              "Hạn mức đã hết hiệu lực. Chọn Tải lại.",
            )}
          </div>
        ) : !valid ? (
          <div role="alert">
            {t(
              "Enter positive whole VND amounts.",
              "Nhập số tiền VND nguyên dương hợp lệ.",
            )}
          </div>
        ) : (
          <>
            <div className="sop-stats">
              {labels.map((label, i) => (
                <button
                  key={i}
                  type="button"
                  aria-pressed={filter === i}
                  onClick={() => choose(filter === i ? -1 : i)}
                >
                  <span>{label}</span>
                  <b>{counts[i]}</b>
                  <i
                    aria-hidden="true"
                    style={{ width: (100 * counts[i]) / rows.length + "%" }}
                  />
                </button>
              ))}
            </div>
            <div className="sop-head">
              <button type="button" onClick={() => choose(-1)}>
                {t("All tickets", "Tất cả phiếu")}
              </button>
              <output>
                {filter === -1 ? t("Pending", "Đang chờ") : labels[filter]} ·{" "}
                {selected.length}/{rows.length}
              </output>
            </div>
            <table>
              <thead>
                <tr>
                  <th>{t("Ticket", "Phiếu")}</th>
                  <th>{t("Required", "Cần duyệt")}</th>
                  <th>{t("Eligible", "Đủ quyền")}</th>
                </tr>
              </thead>
              <tbody>
                {selected.map((row) => (
                  <tr key={row.id}>
                    <th scope="row">
                      {titles.get(row.id) ?? row.id}
                      <span>
                        {row.amount === null ? "—" : money(row.amount, vi)}
                      </span>
                    </th>
                    <td>{row.a === null ? "—" : row.a + " → " + row.b}</td>
                    <td>
                      {row.eligible ?? "—"}
                      {row.short && <strong> · {t("Short", "Thiếu")}</strong>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <small>
              {t(
                "Per ticket · No schedule check · Read only",
                "Theo phiếu · Chưa xét lịch · Chỉ xem",
              )}
            </small>
          </>
        )}
      </div>
    </details>
  );
}
