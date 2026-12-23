import type { Item } from "../shared/work";
import "./workspaceStats.css";

// Each visible record contributes to at most one bar, by its latest update.
function recentUpdates(items: Item[]) {
  const day = (ms: number) => Math.floor((ms + 7 * 3600000) / 86400000);
  const today = day(Date.now());
  const days = Array<number>(7).fill(0);
  for (const item of items) {
    const ago = today - day(Date.parse(item.updated));
    if (ago >= 0 && ago < days.length) days[days.length - 1 - ago]++;
  }
  return days;
}

export default function WorkspaceStats({
  vi,
  items,
}: {
  vi: boolean;
  items: Item[];
}) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const days = recentUpdates(items);
  const peak = Math.max(1, ...days);
  const updated = days.reduce((total, n) => total + n, 0);
  const pending = items.filter((item) => item.state === "pending");
  const assigned = pending.filter((item) => item.assignedReviewer).length;
  const verified = items.filter((item) => item.state === "verified").length;
  const share = items.length ? verified / items.length : 0;
  const locale = vi ? "vi-VN" : "en-US";
  const count = new Intl.NumberFormat(locale);
  const percent = new Intl.NumberFormat(locale, {
    style: "percent",
    maximumFractionDigits: 1,
  });
  const history =
    t(
      "Last update by day, Vietnam time, oldest to today",
      "Lần cập nhật cuối theo ngày, giờ Việt Nam, từ cũ nhất đến hôm nay",
    ) +
    " · " +
    days.join(", ");
  return (
    <dl
      className="ws-stats"
      aria-label={t("Visible contributions", "Đóng góp trong phạm vi xem")}
    >
      <div className="ws-stat-card ws-stat-total">
        <dt>{t("Visible records", "Phiếu hiển thị")}</dt>
        <dd>
          <span className="ws-stat-value">{count.format(items.length)}</span>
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
            <title>{history}</title>
            {days.map((n, i) => {
              const height = (n / peak) * 54;
              return (
                <g key={i}>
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
          <span className="ws-stat-value">{count.format(pending.length)}</span>
          <span className="ws-stat-caption">
            {t("Assigned", "Đã phân công")} · {count.format(assigned)}
          </span>
          <div className="ws-stat-graphic ws-stat-stripes" aria-hidden="true">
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
          <span className="ws-stat-value">{count.format(verified)}</span>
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
            strokeWidth="11"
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
          </svg>
        </dd>
      </div>
    </dl>
  );
}
