import { ProfileTerrain } from "./ProfileTerrain";
import { activitySummary } from "./activitySummary";
import { ScopeName } from "./Projects";
import type { WorkspaceData } from "../shared/session";
import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, LockKeyhole } from "lucide-react";
import type { ActivityEvent } from "../shared/session";
import type { WorkAction, WorkRole } from "../shared/work";
import "./activity.css";

const dayMs = 86_400_000;
const zone = "Asia/Ho_Chi_Minh";

function calendar(year: number) {
  // UTC arithmetic on the server's Vietnam day labels, independent of device time.
  const first = Date.UTC(year, 0, 1);
  const offset = (new Date(first).getUTCDay() + 6) % 7;
  const length = (Date.UTC(year + 1, 0, 1) - first) / dayMs;
  const days = Array.from({ length }, (_, i) => {
    const date = new Date(first + i * dayMs);
    return {
      day: date.toISOString().slice(0, 10),
      month: date.getUTCDate() === 1 ? date.getUTCMonth() : null,
      column: Math.floor((i + offset) / 7) + 1,
      row: ((i + offset) % 7) + 2,
    };
  });
  return { days, weeks: Math.ceil((length + offset) / 7) };
}

export default function Activity({
  pilotLocked,
  items,
  projects,
  vi,
  events,
}: {
  pilotLocked: boolean;
  vi: boolean;
  events: ActivityEvent[];
  projects: WorkspaceData["projects"];
  items: WorkspaceData["items"];
}) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const locale = vi ? "vi-VN" : "en-US";
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: zone }).format(
    new Date(),
  );
  const [year, setYear] = useState(() => Number(today.slice(0, 4)));
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [picked, setPicked] = useState("");
  const [hover, setHover] = useState("");
  const viewport = useRef<HTMLDivElement>(null);
  const heading = useId();
  const help = useId();
  const { days, weeks } = useMemo(() => calendar(year), [year]);
  const [terrain, setTerrain] = useState(false);
  const { byDay, total, last, periods } = useMemo(
    () => activitySummary(events, year, verifiedOnly),
    [events, year, verifiedOnly],
  );
  const maxMonth = Math.max(1, ...periods.map((m) => m.count));
  const selected =
    picked || last || (today.startsWith(year + "-") ? today : days[0].day);
  const detail = byDay.get(selected);
  const rows = [...(detail?.rows ?? [])].sort((a, b) =>
    b.at.localeCompare(a.at),
  );
  const time = new Intl.DateTimeFormat(locale, {
    timeZone: zone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const date = new Intl.DateTimeFormat(locale, {
    timeZone: "UTC",
    dateStyle: "full",
  });
  const count = (day: string) => byDay.get(day)?.outcomes.size ?? 0;
  const outcomes = (n: number) =>
    t(`${n} outcome${n === 1 ? "" : "s"}`, `${n} kết quả`);
  const label = (day: string) => `${day} · ${outcomes(count(day))}`;
  const months = vi
    ? "Th1 Th2 Th3 Th4 Th5 Th6 Th7 Th8 Th9 Th10 Th11 Th12"
    : "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec";
  const actions: Record<WorkAction, string> = {
    setDependency: t("Review prerequisites changed", "Đã đổi điều kiện duyệt"),
    setAmount: t("Simulated amount set", "Đã đặt số tiền giả lập"),
    create: t("Submitted", "Đã gửi"),
    revise: t("Revised", "Đã sửa"),
    appeal: t("Appeal submitted", "Đã đề nghị xem lại"),
    verify: t("Role verified", "Đã xác minh vai trò"),
    changes: t("Changes requested", "Yêu cầu sửa"),
    decline: t("Declined", "Từ chối"),
    grant: t("Export allowed", "Cho phép xuất"),
    pilotLock: t("Pilot lock applied", "Đã khóa theo chế độ thử nghiệm"),
    revoke: t("Export revoked", "Thu hồi quyền xuất"),
    confirm: t("Credit accepted", "Nhận ghi công"),
    withdraw: t("Consent withdrawn", "Rút đồng ý"),
    share: t("Shared", "Đã chia sẻ"),
    unshare: t("Sharing stopped", "Ngừng chia sẻ"),
    export: t("Exported", "Đã xuất"),
    workspaceAccess: t(
      "Workspace permissions reset",
      "Đã thu hồi quyền chia sẻ và xuất",
    ),
    projectAccess: t("Project access changed", "Thay đổi quyền dự án"),
    restore: t("Archived after recovery", "Lưu trữ sau phục hồi"),
    assignReviewer: t("Review access changed", "Thay đổi quyền duyệt"),
    dependencyRelease: t(
      "Slot released · prerequisite changed",
      "Đã trả ca · điều kiện thay đổi",
    ),
    dependencyReopen: t("Prerequisite changed", "Điều kiện đã thay đổi"),
    expireEvidence: t("Evidence expired", "Bằng chứng hết hiệu lực"),
  };
  const roles: Record<WorkRole, string> = {
    detect: t("Reporter", "Người phát hiện"),
    write: t("Author", "Người viết"),
    test: t("Tester", "Người kiểm thử"),
    approve: t("Approver", "Người phê duyệt"),
  };

  useLayoutEffect(() => {
    const scroller = viewport.current;
    const cell = scroller?.querySelector<HTMLButtonElement>(
      '[aria-pressed="true"]',
    );
    if (!scroller || !cell) return;
    const reveal = () => {
      const left = cell.offsetLeft - scroller.scrollLeft;
      if (left < 4 || left + cell.offsetWidth > scroller.clientWidth - 4)
        scroller.scrollLeft = cell.offsetLeft - scroller.clientWidth / 2;
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [selected, terrain]);

  function navigate(next: number) {
    setYear(next);
    setPicked("");
    setHover("");
  }
  return (
    <div className="ws-stack personal-activity">
      <section className="panel ws-box ws-stack" aria-labelledby={heading}>
        <div className="ws-row">
          <h2 id={heading}>
            {t("Contribution activity", "Hoạt động đóng góp")}
          </h2>
          <span className="pa-private">
            <LockKeyhole size={13} aria-hidden="true" />
            {t("Only you", "Chỉ mình bạn")}
          </span>
        </div>
        <div className="ws-row">
          <div
            className="pa-switch"
            role="group"
            aria-label={t("Calendar view", "Dạng lịch")}
          >
            {[false, true].map((mode) => (
              <button
                type="button"
                key={String(mode)}
                aria-pressed={terrain === mode}
                onClick={() => {
                  setHover("");
                  setTerrain(mode);
                }}
              >
                {mode ? "3D" : "2D"}
              </button>
            ))}
          </div>
          {!pilotLocked && (
            <label className="pa-check">
              <input
                type="checkbox"
                checked={verifiedOnly}
                onChange={(e) => {
                  setVerifiedOnly(e.target.checked);
                  setPicked("");
                  setHover("");
                }}
              />
              {t("Verified only", "Chỉ đã xác minh")}
            </label>
          )}
          <div className="pa-years">
            <button
              type="button"
              disabled={year <= 1970}
              aria-label={t("Previous year", "Năm trước")}
              onClick={() => navigate(year - 1)}
            >
              <ChevronLeft size={17} />
            </button>
            <strong>{year}</strong>
            <button
              type="button"
              disabled={year >= Number(today.slice(0, 4))}
              aria-label={t("Next year", "Năm sau")}
              onClick={() => navigate(year + 1)}
            >
              <ChevronRight size={17} />
            </button>
          </div>
        </div>
        <div className="pa-insights">
          <div>
            <span>{t("Outcomes", "Kết quả")}</span>
            <strong>{total}</strong>
          </div>
          <div>
            <span>{t("Active days", "Ngày hoạt động")}</span>
            <strong>{byDay.size}</strong>
          </div>
          <div>
            <span>{t("Active months", "Tháng hoạt động")}</span>
            <strong>{periods.filter((m) => m.count).length}</strong>
          </div>
        </div>
        <details className="scope-info">
          <summary>{t("Counting rules", "Cách tính")}</summary>
          <small>
            {verifiedOnly
              ? t(
                  "Shows your contributions whose current version is verified, accepted by you and approved for export.",
                  "Chỉ hiện đóng góp của bạn có phiên bản hiện tại đã xác minh, được bạn nhận ghi công và được phép xuất.",
                )
              : t(
                  "Includes your reviews and actions on your contributions.",
                  "Gồm các lượt bạn duyệt và hoạt động trên đóng góp của bạn.",
                )}{" "}
            {t(
              "Each outcome counts once per day, month and year. Dates use Vietnam time.",
              "Mỗi kết quả chỉ tính một lần trong từng ngày, tháng và năm, theo giờ Việt Nam.",
            )}
          </small>
        </details>
        {terrain && (
          <ProfileTerrain
            days={days}
            weeks={weeks}
            selected={selected}
            count={count}
            label={label}
            vi={vi}
            onSelect={(day) => {
              setPicked(day);
              setHover("");
            }}
            onHover={setHover}
          />
        )}
        <div className="pa-calendar">
          <div aria-hidden="true" className="pa-days">
            {(vi ? ["T2", "T4", "T6", "CN"] : ["Mon", "Wed", "Fri", "Sun"]).map(
              (d, i) => (
                <span key={d} style={{ gridRow: i * 2 + 2 }}>
                  {d}
                </span>
              ),
            )}
          </div>
          <div className="pa-scroll" ref={viewport}>
            <div
              className="pa-cells"
              role="group"
              aria-label={
                terrain
                  ? t("Day picker", "Chọn ngày")
                  : t("Daily outcomes", "Kết quả từng ngày")
              }
              aria-describedby={help}
              style={{
                gridTemplateColumns: `repeat(${weeks}, minmax(var(--pa-size),1fr))`,
              }}
            >
              {days.map(
                (d) =>
                  d.month !== null && (
                    <span
                      key={d.month}
                      aria-hidden="true"
                      style={{
                        gridRow: 1,
                        gridColumn: d.column + " / span 3",
                      }}
                    >
                      {months.split(" ")[d.month]}
                    </span>
                  ),
              )}
              {days.map(({ day, column, row }, i) => (
                <button
                  key={day}
                  type="button"
                  className="pa-cell"
                  style={{ gridColumn: column, gridRow: row }}
                  data-level={Math.min(4, count(day))}
                  aria-label={label(day)}
                  title={label(day)}
                  aria-pressed={selected === day}
                  tabIndex={selected === day ? 0 : -1}
                  onMouseEnter={() => setHover(day)}
                  onMouseLeave={() => setHover("")}
                  onClick={() => {
                    setPicked(day);
                    setHover("");
                  }}
                  onKeyDown={(e) => {
                    const jumps: Record<string, number> = {
                      ArrowLeft: i - 7,
                      ArrowRight: i + 7,
                      ArrowUp: i - 1,
                      ArrowDown: i + 1,
                      Home: 0,
                      End: days.length - 1,
                    };
                    if (!Object.hasOwn(jumps, e.key)) return;
                    e.preventDefault();
                    const index = Math.max(
                      0,
                      Math.min(days.length - 1, jumps[e.key]),
                    );
                    setHover("");
                    setPicked(days[index].day);
                    viewport.current
                      ?.querySelectorAll<HTMLButtonElement>("button")
                      [index]?.focus({ preventScroll: true });
                  }}
                />
              ))}
            </div>
          </div>
        </div>
        <div className="ws-row pa-key">
          <span>{label(hover || selected)}</span>
          <span id={help} hidden>
            {t(
              "Up or down moves one day. Left or right moves one week. Home and End go to the first and last days of the year.",
              "Dùng phím lên hoặc xuống để đổi ngày, trái hoặc phải để đổi tuần. Home và End đến đầu và cuối năm.",
            )}
          </span>
          <div>
            {[0, 1, 2, 3, 4].map((n) => (
              <span key={n}>
                <i data-level={n} />
                {n === 4 ? "4+" : n}
              </span>
            ))}
          </div>
        </div>
        <div className="pa-chart">
          <div className="pa-chart-heading">
            <b>{t("Monthly outcomes", "Kết quả theo tháng")}</b>
            <output>
              {months.split(" ")[Number(selected.slice(5, 7)) - 1]} ·{" "}
              {outcomes(periods[Number(selected.slice(5, 7)) - 1].count)}
            </output>
          </div>
          <div
            className="pa-months"
            role="group"
            aria-label={t("Monthly outcomes", "Kết quả theo tháng")}
          >
            {periods.map(({ count: n, date: target }, i) => {
              const name = months.split(" ")[i];
              const active = Number(selected.slice(5, 7)) === i + 1;
              return (
                <button
                  key={target}
                  type="button"
                  aria-pressed={active}
                  aria-label={name + " · " + outcomes(n) + " · " + target}
                  title={name + " · " + outcomes(n)}
                  onClick={() => {
                    setPicked(target);
                    setHover("");
                  }}
                >
                  <span className="pa-track">
                    <i style={{ height: (100 * n) / maxMonth + "%" }} />
                  </span>
                  <span className="pa-month-name">{name}</span>
                  <span className="pa-month-num">{i + 1}</span>
                </button>
              );
            })}
          </div>
        </div>
        {!total && (
          <p className="ws-hint">
            {verifiedOnly
              ? t(
                  "No verified outcomes this year.",
                  "Năm này chưa có kết quả đã xác minh.",
                )
              : t(
                  "No activity recorded this year.",
                  "Năm này chưa có hoạt động.",
                )}
          </p>
        )}
      </section>
      <section className="panel ws-box ws-stack">
        <div className="ws-row">
          <div className="pa-date" aria-live="polite" aria-atomic="true">
            <h2>{date.format(new Date(selected + "T00:00:00Z"))}</h2>
            <small>
              {outcomes(count(selected))} · {rows.length}{" "}
              {t(rows.length === 1 ? "event" : "events", "hoạt động")}
            </small>
          </div>
          <input
            aria-label={t("Activity date", "Ngày hoạt động")}
            type="date"
            min={days[0].day}
            max={days[days.length - 1].day}
            value={selected}
            onChange={(e) => {
              if (e.target.value && e.target.validity.valid)
                setPicked(e.target.value);
            }}
          />
        </div>
        {!rows.length && (
          <small>
            {t(
              "No matching activity on this date.",
              "Không có hoạt động phù hợp vào ngày này.",
            )}
          </small>
        )}
        {rows.map((event, i) => (
          <article className="pa-event" key={i}>
            <time dateTime={event.at}>{time.format(new Date(event.at))}</time>
            <div>
              <b>{event.title}</b> ·{" "}
              <ScopeName
                vi={vi}
                projects={projects}
                projectId={items.find((i) => i.id === event.itemId)?.projectId}
              />
              <p>
                {actions[event.action]} ·{" "}
                {event.performed
                  ? t("By you", "Bạn thực hiện")
                  : t("On your contribution", "Trên đóng góp của bạn")}
              </p>
              <small>
                {t("Current contribution role", "Vai trò đóng góp hiện tại")} ·{" "}
                {roles[event.role]}
              </small>
            </div>
          </article>
        ))}
      </section>
    </div>
  );
}
