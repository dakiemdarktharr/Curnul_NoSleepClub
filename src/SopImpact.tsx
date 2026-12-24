import { useEffect, useState } from "react";
import type { WorkspaceData } from "../shared/session";
import { money, hasAmount, effectiveEnd } from "./ReviewLimits";
import "./sopImpact.css";
import { scheduleSlot } from "./scheduleSlot";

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
export function useSopExpiry(deadline: number, clockOffset: number) {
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
  return stale;
}
export function SopImpact({
  queue,
  pairs,
  authorities,
  refreshAt,
  clockOffset,
  items,
  vi,
  now,
}: {
  queue: Queue;
  pairs?: WorkspaceData["pairs"];
  refreshAt?: number;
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
  }, refreshAt ?? Infinity);
  const stale = useSopExpiry(deadline, clockOffset);
  const [before, setBefore] = useState({ op: "≥", value: "50000000" });
  const [after, setAfter] = useState({ op: ">", value: "50000000" });
  const [calendar, showCalendar] = useState(false);
  const [filter, choose] = useState(-1);
  const valid = [before, after].every(
    (r) => /^[1-9][0-9]*$/.test(r.value) && hasAmount(Number(r.value)),
  );
  const assigned = new Set(
    items.filter((item) => item.assignedReviewer).map((item) => item.id),
  );
  const titles = new Map(items.map((i) => [i.id, i.title]));
  const rows = queue.map(({ id, amount, eligible, schedule }) => {
    const dual = pairs?.some((p) => p.item === id) && amount !== null;
    const a = dual ? 2 : required(amount, before),
      b = dual ? 2 : required(amount, after);
    const group = a === null || b === null ? 3 : b > a ? 0 : b < a ? 1 : 2;
    const short = b !== null && eligible !== null && eligible < b;
    const slot = (n: number | null) =>
      scheduleSlot(n, eligible, schedule, assigned.has(id));
    return {
      id,
      amount,
      eligible,
      a,
      b,
      group,
      short,
      from: slot(a),
      to: slot(b),
    };
  });
  const labels = [
    t("Add reviewer", "Thêm người"),
    t("Remove second", "Bớt người"),
    t("Unchanged", "Giữ nguyên"),
    t("No amount", "Thiếu số tiền"),
    t("Short after", "Thiếu sau đổi"),
  ];
  const keys = [
    t("Slot found", "Có ca"),
    t("Short", "Thiếu người"),
    t("No slot", "Không có ca"),
    t("Unknown", "Chưa rõ"),
    t("Blocked", "Bị chặn"),
  ];
  const format = new Intl.DateTimeFormat(vi ? "vi-VN" : "en-GB", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Ho_Chi_Minh",
    hourCycle: "h23",
  });
  function cell(slot: (typeof rows)[number]["from"], previous?: number | null) {
    return (
      <td className={"sop-kind-" + slot.kind}>
        {slot.time === null ? (
          keys[slot.kind]
        ) : (
          <time dateTime={new Date(slot.time).toISOString()}>
            {format.format(slot.time)}
          </time>
        )}
        {previous && slot.time && previous !== slot.time ? (
          <span className="sop-delta">
            {slot.time > previous ? "+" : "−"}
            {Math.abs(slot.time - previous) / 60000} {t("min", "phút")}
          </span>
        ) : null}
      </td>
    );
  }
  const match = (row: (typeof rows)[number], i: number) =>
    calendar ? row.to.kind === i : i === 4 ? row.short : row.group === i;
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
              "Snapshot expired. Select Refresh.",
              "Dữ liệu đã cũ. Chọn Tải lại.",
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
            <div className="sop-head">
              <div className="sop-switch">
                {[
                  t("Authority", "Thẩm quyền"),
                  t("Schedule", "Lịch duyệt"),
                ].map((name, i) => (
                  <button
                    type="button"
                    key={name}
                    aria-pressed={calendar === Boolean(i)}
                    onClick={() => {
                      showCalendar(Boolean(i));
                      choose(-1);
                    }}
                  >
                    {name}
                  </button>
                ))}
              </div>
              {calendar && (
                <strong>
                  {t("Earliest start", "Bắt đầu sớm nhất")} · 30′ · UTC+7
                </strong>
              )}
            </div>
            {calendar ? (
              <div className="sop-compare">
                {(["from", "to"] as const).map((k, i) => {
                  const amounts = keys.map(
                    (_, idx) =>
                      rows.filter((row) => row[k].kind === idx).length,
                  );
                  const label = i ? t("After", "Sau") : t("Before", "Trước");
                  return (
                    <div className="sop-band" key={k}>
                      <div>
                        {label}
                        <b>
                          {amounts[0]}/{rows.length}
                        </b>
                      </div>
                      <div
                        className="sop-track"
                        role="img"
                        aria-label={
                          label +
                          " · " +
                          keys
                            .map((key, j) => key + " " + amounts[j])
                            .join(", ")
                        }
                      >
                        {amounts.map(
                          (n, j) =>
                            n > 0 && (
                              <i
                                key={j}
                                className={"sop-kind-" + j}
                                style={{ flex: n }}
                                title={keys[j] + " · " + n}
                              />
                            ),
                        )}
                      </div>
                    </div>
                  );
                })}
                <div className="sop-key">
                  <strong>{t("After", "Sau")}</strong>
                  {keys.map((key, i) => (
                    <button
                      type="button"
                      key={key}
                      className={"sop-kind-" + i}
                      aria-pressed={filter === i}
                      onClick={() => choose(filter === i ? -1 : i)}
                    >
                      {key} <b>{counts[i]}</b>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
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
            )}
            <div className="sop-head">
              <button type="button" onClick={() => choose(-1)}>
                {t("All tickets", "Tất cả phiếu")}
              </button>
              <output>
                {filter === -1
                  ? t("Pending", "Đang chờ")
                  : calendar
                    ? keys[filter]
                    : labels[filter]}{" "}
                · {selected.length}/{rows.length}
              </output>
            </div>
            <table>
              <thead>
                <tr>
                  <th>{t("Ticket", "Phiếu")}</th>
                  <th>
                    {calendar
                      ? t("Before", "Trước")
                      : t("Required", "Cần duyệt")}
                  </th>
                  <th>
                    {calendar ? t("After", "Sau") : t("Eligible", "Đủ quyền")}
                  </th>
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
                    {calendar ? (
                      <>
                        {cell(row.from)}
                        {cell(row.to, row.from.time)}
                      </>
                    ) : (
                      <>
                        <td>{row.a === null ? "—" : row.a + " → " + row.b}</td>
                        <td>
                          {row.eligible ?? "—"}
                          {row.short && (
                            <strong> · {t("Short", "Thiếu")}</strong>
                          )}
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            <small>
              {calendar
                ? t(
                    "Declared availability · Each ticket separately · No booking",
                    "Lịch đã khai báo · Từng phiếu riêng · Không giữ chỗ",
                  )
                : t(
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
