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
            "30 min · Declared slots only · No reservations",
            "30 phút · Chỉ xét lịch khai báo · Không giữ chỗ",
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
