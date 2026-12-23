import { useId, useLayoutEffect, useRef, useState } from "react";
import { ArrowUpRight, ChevronLeft, ChevronRight, X } from "lucide-react";
import type { Item } from "../shared/work";
import { recordInsights } from "./recordInsightsData";
import "./recordInsights.css";

type Props = {
  vi: boolean;
  items: Item[];
  now: number;
  onOpen: (id: string) => void;
};
type State = Item["state"];
const states: State[] = [
  "pending",
  "verified",
  "changes",
  "declined",
  "expired",
];
const spans = [7, 30, 90] as const;
const pageSize = 5;

export default function RecordInsights({ vi, items, now, onOpen }: Props) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const [span, setSpan] = useState<(typeof spans)[number]>(7);
  const [status, setStatus] = useState<State | "all">("all");
  const [selected, setSelected] = useState("");
  const [page, setPage] = useState(0);
  const [focus, setFocus] = useState<number | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const heading = useId();
  const labels: Record<State, string> = {
    pending: t("In review", "Chờ duyệt"),
    verified: t("Verified", "Đã xác minh"),
    changes: t("Changes requested", "Cần sửa"),
    declined: t("Declined", "Từ chối"),
    expired: t("Evidence expired", "Hết hạn"),
  };
  const { buckets, rows, counts } = recordInsights(items, span, now);
  const active = buckets.find((bucket) => bucket.from === selected);
  const matches = active ? new Set(active.ids) : null;
  const filtered = rows.filter(
    (row) =>
      (!matches || matches.has(row.id)) &&
      (status === "all" || row.state === status),
  );
  const totalPages = Math.ceil(filtered.length / pageSize);
  const currentPage = Math.min(page, Math.max(0, totalPages - 1));
  const offset = currentPage * pageSize;
  const series = status === "all" ? states : [status];
  const totals = buckets.map((b) =>
    series.reduce((n, k) => n + b.counts[k], 0),
  );
  const max = Math.max(1, ...totals);
  const formatDate = new Intl.DateTimeFormat(vi ? "vi-VN" : "en-US", {
    day: "numeric",
    month: "short",
    timeZone: "Asia/Ho_Chi_Minh",
  });
  const short = (iso: string) => formatDate.format(new Date(iso));
  const tick = (iso: string) => {
    const [, month, day] = iso.split("-");
    if (span === 30) return day;
    return vi ? day + "/" + month : month + "/" + day;
  };
  const range = (b: (typeof buckets)[number]) =>
    b.from === b.to ? short(b.from) : short(b.from) + " – " + short(b.to);
  const showChart = !!rows.length;
  useLayoutEffect(() => {
    const element = scroller.current;
    if (element) element.scrollLeft = element.scrollWidth;
  }, [span, showChart]);

  if (!items.length) return null;
  return (
    <section className="panel ws-box ri" aria-labelledby={heading}>
      <div className="ri-line">
        <h2 id={heading}>{t("Latest updates", "Cập nhật gần nhất")}</h2>
        <div
          role="group"
          aria-label={t("Date range", "Khoảng thời gian")}
          className="ri-ranges"
        >
          {spans.map((days) => (
            <button
              key={days}
              type="button"
              aria-pressed={span === days}
              onClick={() => {
                setSpan(days);
                setSelected("");
                setPage(0);
                setFocus(null);
              }}
            >
              {days} {t("days", "ngày")}
            </button>
          ))}
        </div>
      </div>
      {showChart && (
        <>
          <div
            className="ri-legend"
            role="group"
            aria-label={t("Filter by status", "Lọc theo trạng thái")}
          >
            {(["all", ...states] as const).map((key) => {
              const label =
                key === "all"
                  ? t("All statuses", "Mọi trạng thái")
                  : labels[key];
              const count = key === "all" ? rows.length : counts[key];
              if (!count && key !== status) return null;
              return (
                <button
                  type="button"
                  key={key}
                  data-state={key}
                  aria-label={label}
                  aria-pressed={status === key}
                  onClick={() => {
                    setStatus(key === status ? "all" : key);
                    setSelected("");
                    setPage(0);
                  }}
                >
                  {key !== "all" && (
                    <span className="ri-dot" aria-hidden="true" />
                  )}
                  {label}
                  <b>{count}</b>
                </button>
              );
            })}
          </div>
          <div className="ri-chart">
            <div className="ri-axis" aria-hidden="true">
              <span>{max}</span>
              {max % 2 === 0 && <span>{max / 2}</span>}
              <span>0</span>
            </div>
            <div className="ri-scroller" ref={scroller}>
              <div
                className="ri-columns"
                role="group"
                aria-label={t("Updates by date", "Cập nhật theo ngày")}
                style={{
                  gridTemplateColumns:
                    "repeat(" + buckets.length + ", minmax(0,1fr))",
                  minWidth: buckets.length * (span === 30 ? 27 : 38),
                }}
              >
                {buckets.map((bucket, i) => {
                  const day =
                    bucket.from +
                    (bucket.to !== bucket.from ? " – " + bucket.to : "");
                  const breakdown = series
                    .filter((k) => bucket.counts[k])
                    .map((k) => labels[k] + " " + bucket.counts[k]);
                  const description = [
                    day,
                    String(totals[i]),
                    ...breakdown,
                  ].join(" · ");
                  return (
                    <button
                      type="button"
                      key={bucket.from}
                      title={description}
                      aria-label={description}
                      aria-pressed={active === bucket}
                      tabIndex={(focus ?? buckets.length - 1) === i ? 0 : -1}
                      onFocus={() => setFocus(i)}
                      onKeyDown={(event) => {
                        const to =
                          event.key === "ArrowLeft"
                            ? i - 1
                            : event.key === "ArrowRight"
                              ? i + 1
                              : event.key === "Home"
                                ? 0
                                : event.key === "End"
                                  ? buckets.length - 1
                                  : null;
                        if (to === null) return;
                        event.preventDefault();
                        event.currentTarget.parentElement
                          ?.querySelectorAll("button")
                          [
                            Math.max(0, Math.min(to, buckets.length - 1))
                          ]?.focus();
                      }}
                      onClick={() => {
                        setSelected(active === bucket ? "" : bucket.from);
                        setPage(0);
                      }}
                    >
                      <span className="ri-stack" aria-hidden="true">
                        {series.map(
                          (key) =>
                            bucket.counts[key] > 0 && (
                              <span
                                key={key}
                                data-state={key}
                                style={{
                                  height:
                                    (100 * bucket.counts[key]) / max + "%",
                                }}
                              />
                            ),
                        )}
                        {totals[i] > 0 && <b>{totals[i]}</b>}
                      </span>
                      <span className="ri-tick" aria-hidden="true">
                        {tick(bucket.from)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
          <div className="ri-line ri-result">
            <strong aria-live="polite">
              {filtered.length}{" "}
              {vi ? "phiếu" : filtered.length === 1 ? "record" : "records"}
            </strong>
            {active ? (
              <button
                className="ri-clear"
                type="button"
                aria-label={t("Clear date filter", "Bỏ lọc ngày")}
                onClick={() => {
                  setSelected("");
                  setPage(0);
                }}
              >
                {range(active)} <X size={14} aria-hidden="true" />
              </button>
            ) : (
              <span>
                {short(buckets[0].from)} –{" "}
                {short(buckets[buckets.length - 1].to)}
              </span>
            )}
          </div>
        </>
      )}
      {!filtered.length ? (
        <p className="ri-empty">
          {t("No matching records.", "Không có phiếu phù hợp.")}
        </p>
      ) : (
        <>
          <table aria-label={t("Matching records", "Phiếu phù hợp")}>
            <thead>
              <tr>
                <th scope="col">{t("Updated", "Cập nhật")}</th>
                <th scope="col">{t("Title", "Tiêu đề")}</th>
                <th scope="col">{t("Status", "Trạng thái")}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.slice(offset, offset + pageSize).map((row) => (
                <tr key={row.id}>
                  <td>
                    <time dateTime={row.updated}>{short(row.updated)}</time>
                  </td>
                  <td>
                    <button
                      className="ri-open"
                      type="button"
                      aria-label={t("Open ", "Mở ") + row.title}
                      onClick={() => onOpen(row.id)}
                    >
                      <span>{row.title}</span>
                      <ArrowUpRight size={15} aria-hidden="true" />
                    </button>
                  </td>
                  <td>
                    <span className="ri-state" data-state={row.state}>
                      <span aria-hidden="true" className="ri-dot" />
                      {labels[row.state]}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {totalPages > 1 && (
            <div className="ri-pages">
              <button
                type="button"
                aria-label={t("Previous page", "Trang trước")}
                disabled={!currentPage}
                onClick={() => setPage(currentPage - 1)}
              >
                <ChevronLeft size={16} />
              </button>
              <span aria-live="polite">
                {currentPage + 1} / {totalPages}
              </span>
              <button
                type="button"
                aria-label={t("Next page", "Trang sau")}
                disabled={currentPage + 1 >= totalPages}
                onClick={() => setPage(currentPage + 1)}
              >
                <ChevronRight size={16} />
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
