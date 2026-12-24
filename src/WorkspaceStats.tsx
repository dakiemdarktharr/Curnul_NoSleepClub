import type { Item } from "../shared/work";
import "./workspaceStats.css";

import { recordInsights } from "./recordInsightsData";

export default function WorkspaceStats({
  vi,
  items,
  now,
}: {
  vi: boolean;
  items: Item[];
  now: number;
}) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const { buckets } = recordInsights(items, 7, now);
  const days = buckets.map((bucket) => bucket.ids.length);
  const peak = Math.max(1, ...days);
  const updated = days.reduce((total, n) => total + n, 0);
  const pending = items.filter((item) => item.state === "pending");
  const assigned = pending.filter((item) => item.assignedReviewer).length;
  const verified = items.filter((item) => item.state === "verified").length;
  const share = items.length ? verified / items.length : 0;
  const locale = vi ? "vi-VN" : "en-US";
  const count = new Intl.NumberFormat(locale);
  const value = (n: number) => (
    <span className="ws-stat-value" data-compact={n >= 1000 || undefined}>
      {count.format(n)}
    </span>
  );
  const percent = new Intl.NumberFormat(locale, {
    style: "percent",
    maximumFractionDigits: 1,
  });
  const date = new Intl.DateTimeFormat(locale, {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
  });
  const labels = buckets.map(
    ({ from }, i) =>
      `${date.format(new Date(from))} · ${count.format(days[i])}`,
  );
  const history =
    t(
      "Last update by day, Vietnam time, oldest to today",
      "Lần cập nhật cuối theo ngày, giờ Việt Nam, từ cũ nhất đến hôm nay",
    ) +
    " · " +
    labels.join(", ");
  return (
    <dl
      className="ws-stats"
      aria-label={t("Visible contributions", "Đóng góp trong phạm vi xem")}
    >
      <div className="ws-stat-card ws-stat-total">
        <dt>{t("Visible records", "Phiếu hiển thị")}</dt>
        <dd>
          {value(items.length)}
          <span className="ws-stat-caption">
            {t("Updated in 7 days", "Cập nhật 7 ngày qua")} ·{" "}
            {count.format(updated)}
          </span>
          <svg
            className="ws-stat-graphic"
            viewBox="0 0 81 56"
            role="img"
            aria-label={history}
          >
            {days.map((n, i) => {
              const height = (n / peak) * 54;
              return (
                <g key={i}>
                  <title>{labels[i]}</title>
                  <rect
                    x={i * 12}
                    y="1"
                    width="9"
                    height="54"
                    rx="4.5"
                    fillOpacity=".15"
                  />
                  {n > 0 && (
                    <rect
                      x={i * 12}
                      y={55 - height}
                      width="9"
                      height={height}
                      rx={Math.min(4.5, height / 2)}
                    />
                  )}
                </g>
              );
            })}
          </svg>
        </dd>
      </div>
      <div className="ws-stat-card ws-stat-pending">
        <dt>{t("Awaiting review", "Chờ duyệt")}</dt>
        <dd>
          {value(pending.length)}
          <span className="ws-stat-caption">
            {t("Assigned", "Đã phân công")} · {count.format(assigned)}
          </span>
          <div
            className="ws-stat-graphic ws-stat-stripes"
            aria-hidden="true"
            title={
              t("Assigned", "Đã phân công") + ` · ${assigned}/${pending.length}`
            }
          >
            <div
              style={{
                width:
                  (pending.length ? (100 * assigned) / pending.length : 0) +
                  "%",
              }}
            />
          </div>
        </dd>
      </div>
      <div className="ws-stat-card ws-stat-verified">
        <dt>{t("Verified records", "Đã xác minh")}</dt>
        <dd>
          {value(verified)}
          <span className="ws-stat-caption">
            {t("Of visible records", "Tỷ lệ trong số phiếu")} ·{" "}
            {items.length ? percent.format(share) : "—"}
          </span>
          <svg
            className="ws-stat-graphic"
            aria-hidden="true"
            viewBox="0 0 72 72"
            fill="none"
            stroke="currentColor"
            strokeWidth="10"
          >
            <circle cx="36" cy="36" r="30" strokeOpacity=".15" />
            <circle
              cx="36"
              cy="36"
              r="30"
              pathLength="100"
              transform="rotate(-90 36 36)"
              strokeDasharray={`${share * 100} 100`}
            />
            {verified > 0 && (
              <path
                d="M24 36l8 8 16-17"
                strokeWidth="5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
          </svg>
        </dd>
      </div>
    </dl>
  );
}
