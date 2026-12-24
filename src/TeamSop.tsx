import { usePairQueue } from "./PairQueue";
import { useState } from "react";
import type { WorkspaceData, SopRule } from "../shared/session";
import { useSopExpiry } from "./SopImpact";
import { money, hasAmount } from "./ReviewLimits";
import "./teamSop.css";

type Draft = { op: SopRule["op"]; value: string };
type Props = {
  vi: boolean;
  busy: boolean;
  data: WorkspaceData;
  now: number;
  clockOffset: number;
  send: (action: string, fields: Record<string, unknown>) => Promise<boolean>;
};
export function TeamSop({ data, vi, busy, now, clockOffset, send }: Props) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const [before, setBefore] = useState<Draft>({ op: "≥", value: "50000000" });
  const [after, setAfter] = useState<Draft>({ op: ">", value: "50000000" });
  const [visible, show] = useState(false);
  const [changedOnly, toggle] = useState(false);
  const projects = data.projects.filter(
    (p) => p.controlled && p.sopQueue?.length,
  );
  const deadline = projects.reduce(
    (min, p) => Math.min(min, p.sopRefreshAt ?? Infinity),
    Infinity,
  );
  const stale = useSopExpiry(deadline, clockOffset);
  const valid = [before, after].every(
    (r) => /^[1-9][0-9]*$/.test(r.value) && hasAmount(Number(r.value)),
  );
  const plan = data.sopPlan;
  const stages = ["before", "after"] as const;
  const rules = {
    before: { op: before.op, value: Number(before.value) },
    after: { op: after.op, value: Number(after.value) },
  };
  const current =
    visible &&
    valid &&
    plan &&
    stages.every(
      (k) =>
        plan.rules[k].value === rules[k].value &&
        plan.rules[k].op === rules[k].op,
    );
  const titles = new Map(data.items.map((i) => [i.id, i.title]));
  const names = new Map(data.members.map((m) => [m.id, m.name]));
  const rows = projects.flatMap((p) =>
    p.sopQueue!.map((row) => ({ ...row, project: p.name })),
  );
  const pendingIds = new Set(rows.map((r) => r.id));
  const state = usePairQueue(data, clockOffset);
  const held = state.held.filter((s) => pendingIds.has(s.item));
  const rebook = state.rebook.filter((p) => pendingIds.has(p.item));
  const declined = new Map<string, number[]>();
  for (const d of state.upcoming) {
    const starts = declined.get(d.item) ?? [];
    starts.push(d.start);
    declined.set(d.item, starts);
  }
  const pairs = new Map(data.pairs?.map((p) => [p.item, p]));
  const missing = rows.filter((r) => r.amount === null).length;
  const total = rows.length - missing;
  const locale = vi ? "vi-VN" : "en-GB";
  const date = new Intl.DateTimeFormat(locale, {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Ho_Chi_Minh",
    hourCycle: "h23",
  });
  function field(label: string, r: Draft, set: (v: Draft) => void) {
    return (
      <div>
        <strong>{label} · VND</strong>
        <div className="sop-field">
          <select
            disabled={busy}
            aria-label={label + t(" operator", " phép so sánh")}
            value={r.op}
            onChange={(e) => {
              show(false);
              set({ ...r, op: e.target.value === ">" ? ">" : "≥" });
            }}
          >
            <option>≥</option>
            <option>{">"}</option>
          </select>
          <input
            disabled={busy}
            aria-label={label + " VND"}
            inputMode="numeric"
            value={r.value}
            onChange={(e) => {
              show(false);
              set({ ...r, value: e.target.value });
            }}
          />
        </div>
      </div>
    );
  }
  const headings = { before: t("Before", "Trước"), after: t("After", "Sau") };
  function result(report: NonNullable<WorkspaceData["sopPlan"]>) {
    const byTicket = stages.map(
      (k) => new Map(report[k].assignments.map((a) => [a.id, a])),
    );
    const changed = rows.filter((r) => {
      const [a, b] = byTicket.map((m) => m.get(r.id));
      return (
        a?.start !== b?.start ||
        a?.reviewers.some((uid) => !b?.reviewers.includes(uid)) ||
        a?.reviewers.length !== b?.reviewers.length
      );
    });
    return (
      <>
        <div className="team-totals">
          {stages.map((k) => {
            const { assignments, complete } = report[k];
            const updates = assignments.filter((a) => {
              const old = data.slots.find((s) => s.item === a.id);
              return !old || old.secondary !== a.reviewers[1];
            });
            const pairs = updates.filter(
              (a) => a.reviewers.length === 2,
            ).length;

            return (
              <div key={k}>
                <strong>
                  {headings[k]} · {t("Scheduled", "Xếp được")}
                </strong>
                <b>
                  {assignments.length}
                  <span>/{total}</span>
                </b>
                <div className="team-meter">
                  <i
                    style={{
                      width:
                        (total ? (100 * assignments.length) / total : 0) + "%",
                    }}
                  />
                </div>
                <span>
                  {complete
                    ? t(
                        "Optimal for declared slots",
                        "Tối ưu theo lịch khai báo",
                      )
                    : t(
                        "Search limit · Best found",
                        "Hết lượt tìm · Tốt nhất đã tìm thấy",
                      )}
                </span>
                <button
                  type="button"
                  disabled={
                    busy || !updates.length || !report.preview || changedOnly
                  }
                  onClick={async () => {
                    const text = t(
                      "Book all proposed changes across controlled projects? Only scheduled tickets will change. Two-reviewer tickets require both confirmations for this version, even after release.",
                      "Giữ tất cả ca đề xuất trên các dự án có hạn mức? Chỉ phiếu xếp được mới thay đổi. Phiếu hai người cần cả hai xác nhận cho phiên bản này, kể cả khi hủy lịch.",
                    );
                    if (
                      !window.confirm(
                        [
                          headings[k] +
                            " · " +
                            updates.length +
                            t(" changes", " thay đổi") +
                            " · " +
                            pairs +
                            t(" pairs", " cặp"),
                          text,
                          complete
                            ? ""
                            : t(
                                "Search limit reached.",
                                "Đã chạm giới hạn tìm kiếm.",
                              ),
                        ].join("\n"),
                      )
                    )
                      return;
                    show(false);
                    await send("applySop", {
                      ...rules,
                      scenario: k,
                      preview: report.preview,
                    });
                  }}
                >
                  {t("Book", "Giữ lịch")} · {headings[k]} ({updates.length})
                </button>
              </div>
            );
          })}
        </div>
        <div className="sop-head">
          <button
            type="button"
            aria-pressed={changedOnly}
            onClick={() => toggle(!changedOnly)}
          >
            {t("Changes", "Thay đổi")} · {changed.length}
          </button>
          <time dateTime={new Date(now).toISOString()}>
            {t("Snapshot", "Dữ liệu lúc")} · {date.format(now)} UTC+7
          </time>
        </div>
        <table>
          <thead>
            <tr>
              <th>{t("Ticket", "Phiếu")}</th>
              <th>{headings.before}</th>
              <th>{headings.after}</th>
            </tr>
          </thead>
          <tbody>
            {(changedOnly ? changed : rows).map((row) => (
              <tr key={row.id}>
                <th scope="row">
                  {titles.get(row.id) ?? row.id}
                  <span>
                    {row.project} · #{row.id.slice(-6)}
                  </span>
                  <span>
                    {row.amount === null
                      ? t("No amount", "Thiếu số tiền")
                      : money(row.amount, vi)}
                  </span>
                </th>
                {byTicket.map((map, i) => {
                  const a = map.get(row.id);
                  return (
                    <td key={i}>
                      {a ? (
                        <>
                          <time dateTime={new Date(a.start).toISOString()}>
                            {date.format(a.start)}
                          </time>
                          {a.reviewers.map((uid) => (
                            <span key={uid}>{names.get(uid) ?? "—"}</span>
                          ))}
                        </>
                      ) : row.amount === null ? (
                        "—"
                      ) : row.schedule?.blocked ? (
                        t("Blocked", "Bị chặn")
                      ) : (
                        t("Unplaced", "Chưa xếp")
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <small>
          {t(
            "30 min · Preview only · First name leads",
            "30 phút · Xem trước · Tên đầu duyệt chính",
          )}
        </small>
      </>
    );
  }
  return (
    <details className="sop team-sop">
      <summary>
        {t("Team schedule", "Lịch toàn nhóm")} · {projects.length}{" "}
        {t("controlled projects", "dự án có hạn mức")}
      </summary>
      <div className="sop-inner">
        {!current && rebook.length > 0 && (
          <section className="team-held team-rebook" aria-live="polite">
            <div className="sop-head">
              <strong>
                {t("To reschedule", "Cần xếp lại")} · {rebook.length}
              </strong>
              <span>UTC+7</span>
            </div>
            {rebook.map(({ item }) => (
              <div key={item}>
                <div>
                  <b>{titles.get(item)}</b>
                  <span>
                    {rows.find((r) => r.id === item)?.project} · #
                    {item.slice(-6)}
                  </span>
                </div>
                <div>
                  {declined.has(item) ? (
                    <>
                      {t(
                        "Second reviewer declined",
                        "Người thứ hai từ chối giờ hẹn",
                      )}
                      {declined.get(item)!.map((start) => (
                        <span key={start}>
                          <time dateTime={new Date(start).toISOString()}>
                            {date.format(start)}
                          </time>
                        </span>
                      ))}
                    </>
                  ) : (
                    t("Two reviewers required", "Cần hai người duyệt")
                  )}
                </div>
              </div>
            ))}
          </section>
        )}
        <div className="sop-rules">
          {field(t("Team before", "Ngưỡng trước"), before, setBefore)}
          {field(t("Team after", "Ngưỡng sau"), after, setAfter)}
        </div>
        <div className="sop-head">
          <button
            type="button"
            disabled={busy || !valid || !total}
            onClick={async () => {
              show(false);
              toggle(false);
              show(await send("simulateSop", rules));
            }}
          >
            {t("Simulate team schedule", "Mô phỏng lịch nhóm")}
          </button>
          <span>
            {t("Pending", "Đang chờ")} {rows.length} ·{" "}
            {t("No amount", "Thiếu số tiền")} {missing}
          </span>
        </div>
        {!current && held.length > 0 && (
          <section className="team-held" aria-live="polite">
            <div className="sop-head">
              <strong>
                {t("Reserved", "Đã giữ lịch")} · {held.length}
              </strong>
              <span>UTC+7</span>
            </div>
            {held.map((s) => (
              <div key={s.booking}>
                <div>
                  <b>{titles.get(s.item)}</b>
                  <span>
                    {names.get(s.reviewer)}
                    {s.secondary ? " + " + names.get(s.secondary) : ""}
                  </span>
                </div>
                <div>
                  <time dateTime={new Date(s.start).toISOString()}>
                    {date.format(s.start)}
                  </time>
                  {s.secondary && (
                    <span>
                      {pairs.get(s.item)?.cosigned
                        ? t("Second review confirmed", "Đã xác nhận lần hai")
                        : t("Awaiting second review", "Chờ xác nhận thứ hai")}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </section>
        )}
        {!valid ? (
          <div role="alert">
            {t("Use positive whole VND amounts.", "Nhập số tiền nguyên dương.")}
          </div>
        ) : (
          current &&
          plan &&
          (stale ? (
            <div role="alert">
              {t(
                "Snapshot expired. Run again.",
                "Dữ liệu đã cũ. Chạy lại mô phỏng.",
              )}
            </div>
          ) : (
            result(plan)
          ))
        )}
      </div>
    </details>
  );
}
