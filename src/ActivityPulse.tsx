import { streams, type Row } from "./data";
import { monthlyCounts, palette } from "./Dashboard";
import { ArrowUpRight, Check } from "lucide-react";

export function ActivityPulse({
  rows,
  vi,
  stream,
  choose,
}: {
  rows: Row[];
  vi: boolean;
  stream: number | null;
  choose: (i: number | null) => void;
}) {
  const groups = streams.map((label, i) => {
    const subset = rows.filter((r) => r.stream === i);
    return {
      label: label[+vi],
      total: subset.length,
      values: monthlyCounts(subset),
    };
  });
  const max = Math.max(1, ...groups.flatMap((g) => g.values));
  const month = new Intl.DateTimeFormat(vi ? "vi" : "en", {
    month: "short",
    timeZone: "UTC",
  });
  return (
    <section
      aria-label={vi ? "Lọc nghiệp vụ" : "Filter by workstream"}
      className="pulse"
    >
      {groups.map(({ label, total, values }, i) => (
        <button
          key={i}
          aria-pressed={stream === i}
          onClick={() => choose(i === stream ? null : i)}
          style={{ background: palette[i] }}
        >
          <span>
            {label}
            {stream === i ? <Check size={16} /> : <ArrowUpRight size={16} />}
          </span>
          <div>
            <b>{total}</b>
            <svg
              viewBox="0 0 95 52"
              role="img"
              aria-label={
                (vi ? "Theo tháng" : "Monthly counts") +
                " · " +
                values.join(", ")
              }
            >
              {values.map((v, k) => (
                <g key={k}>
                  <title>
                    {month.format(Date.UTC(2026, k, 1)) + " · " + v}
                  </title>
                  <path
                    d={`M${k * 8 + 3} 1v50`}
                    stroke="currentColor"
                    opacity=".17"
                    strokeWidth={5}
                    strokeDasharray="2 2"
                  />
                  <rect
                    x={k * 8 + 0.5}
                    y={51 - (v / max) * 50}
                    width="5"
                    height={(v / max) * 50}
                    fill="currentColor"
                    rx="1"
                  />
                </g>
              ))}
            </svg>
          </div>
        </button>
      ))}
    </section>
  );
}
