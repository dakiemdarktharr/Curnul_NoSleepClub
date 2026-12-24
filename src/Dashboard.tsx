import { ContributionFlow } from "./ContributionFlow";
import { useState } from "react";
import { days, streams, roles, type Row } from "./data";

type Props = { rows: Row[]; vi: boolean };
export const palette = ["#ff763f", "#b8a7fc", "#d4e99b", "#ffe3c6", "#7dcbda"];

export function Bars({
  values,
  dots = false,
}: {
  values: number[];
  dots?: boolean;
}) {
  const max = Math.max(...values, 1);
  return (
    <svg aria-hidden width="96" height="42" viewBox="0 0 98 42">
      {values.map((n, i) => {
        const h = (n * 36) / max;
        return dots ? (
          <g key={i} fill="currentColor">
            <path
              d={`M${i * 7 + 3} 39v-34`}
              stroke="currentColor"
              strokeDasharray="1 4"
              opacity=".32"
            />
            <circle
              cx={i * 7 + 3}
              cy={39 - h}
              r={n ? 3 : 1.65}
              opacity={n ? 1 : 0.5}
            />
            {n > 0 && (
              <path
                d={`M${i * 7 + 3} 39v-${h}`}
                stroke="currentColor"
                strokeWidth="2"
              />
            )}
          </g>
        ) : (
          <rect
            key={i}
            x={i * 7}
            y={41 - h}
            height={Math.max(h, 1)}
            width="4.8"
            rx="1"
            fill="currentColor"
          />
        );
      })}
    </svg>
  );
}
export function monthlyCounts(rows: Row[]) {
  const counts = Array<number>(12).fill(0);
  for (const row of rows) counts[Number(row.day.slice(5, 7)) - 1]++;
  return counts;
}
export function MonthlyStrip({
  values,
  peak,
  vi,
}: {
  values: number[];
  peak: number;
  vi: boolean;
}) {
  const labels = values.map(
    (n, i) =>
      new Intl.DateTimeFormat(vi ? "vi" : "en", {
        month: "short",
        timeZone: "UTC",
      }).format(Date.UTC(2026, i, 1)) +
      " · " +
      n,
  );
  return (
    <svg
      className="month-strip"
      viewBox="0 0 144 53"
      role="img"
      aria-label={
        (vi ? "Đã duyệt theo tháng" : "Verified by month") +
        " · " +
        labels.join(", ")
      }
    >
      {values.map((n, i) => {
        const h = (36 * n) / Math.max(1, peak);
        return (
          <g key={i}>
            <title>{labels[i]}</title>
            <rect
              x={i * 12 + 1}
              y={2}
              width={9}
              height={36}
              rx={2}
              fill="currentColor"
              opacity=".1"
            />
            <rect
              x={i * 12 + 1}
              y={38 - h}
              width={9}
              height={h}
              rx={2}
              fill={n === Math.max(...values) ? palette[0] : palette[3]}
            />
          </g>
        );
      })}
      {[0, 5, 11].map((i) => (
        <text
          key={i}
          x={i === 0 ? 1 : i === 5 ? 65 : 142}
          y={51}
          textAnchor={i === 0 ? "start" : i === 5 ? "middle" : "end"}
          fontSize={11}
          fill="currentColor"
        >
          {labels[i].split(" · ")[0]}
        </text>
      ))}
    </svg>
  );
}
export function TeamBars({ rows, vi }: Props) {
  return (
    <div className="team-bars">
      {streams.map((s, i) => {
        const n = rows.filter((r) => r.stream === i).length;
        return n ? (
          <i
            key={i}
            style={{ flex: n, background: palette[i] }}
            title={s[+vi] + " · " + n}
          />
        ) : null;
      })}
    </div>
  );
}

export function WorkMix({ rows, vi }: Props) {
  const [byRole, setByRole] = useState(false);
  const [active, setActive] = useState(-1);
  const [pinned, pin] = useState(-1);
  const index = active < 0 ? pinned : active;
  const groups = (byRole ? roles : streams).map((names, i) => ({
    name: names[+vi],
    n: rows.filter((r) => (byRole ? r.role : r.stream) === i).length,
  }));
  const total = rows.length;
  const n = index < 0 ? total : groups[index].n;
  const ratio = (v: number) => (total ? (100 * v) / total : 0);
  const percent = (n: number) =>
    ratio(n).toLocaleString(vi ? "vi" : "en", {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }) + "%";
  let offset = 0;
  const select = (i: number) => pin(pinned === i ? -1 : i);
  return (
    <section className="panel mix">
      <div className="between">
        <h2>{vi ? "Cơ cấu" : "Breakdown"}</h2>
        <select
          aria-label={vi ? "Phân nhóm" : "Group by"}
          value={+byRole}
          onChange={(e) => {
            pin(-1);
            setActive(-1);
            setByRole(!!Number(e.target.value));
          }}
        >
          <option value="0">{vi ? "Nghiệp vụ" : "Workstream"}</option>
          <option value="1">{vi ? "Vai trò" : "Role"}</option>
        </select>
      </div>
      <div className="wheel">
        <svg
          viewBox="0 0 160 160"
          aria-hidden
          onMouseLeave={() => setActive(-1)}
        >
          <circle
            cx="80"
            cy="80"
            r="67"
            fill="none"
            stroke="#303034"
            strokeWidth="20"
          />
          {groups.map(({ name, n }, i) => {
            const portion = ratio(n);
            const start = offset;
            offset += portion;
            return n ? (
              <circle
                key={name}
                transform="rotate(-90 80 80)"
                cx="80"
                cy="80"
                r="67"
                fill="none"
                stroke={palette[i]}
                strokeWidth={index === i ? 25 : 20}
                pathLength="100"
                strokeDasharray={Math.max(0.02, portion - 0.7) + " 100"}
                strokeDashoffset={-start}
                opacity={index < 0 || index === i ? 1 : 0.35}
                onMouseEnter={() => setActive(i)}
                onClick={() => select(i)}
              />
            ) : null;
          })}
        </svg>
        <div>
          <strong>{index < 0 ? n : percent(n)}</strong>
          {index < 0 ? (vi ? "Tổng" : "Total") : n + " / " + total}
        </div>
      </div>
      <div className="mix-legend">
        {groups.map(({ name, n }, i) => (
          <button
            key={name}
            aria-pressed={pinned === i}
            onMouseEnter={() => setActive(i)}
            onMouseLeave={() => setActive(-1)}
            onFocus={() => setActive(i)}
            onBlur={() => setActive(-1)}
            onClick={() => select(i)}
          >
            <i style={{ background: palette[i] }} />
            {name}
            <span className="mix-percent">{percent(n)}</span>
            <strong>{n}</strong>
            <span
              aria-hidden
              className="mix-fill"
              style={{ width: ratio(n) + "%", background: palette[i] }}
            />
          </button>
        ))}
      </div>
    </section>
  );
}
export function Volume({ rows, vi }: Props) {
  const [flow, setFlow] = useState(false);
  const [monthly, setMonthly] = useState(false);
  const [hover, show] = useState(-1);
  const [pinned, pin] = useState(-1);
  const [focused, focusBar] = useState(-1);
  const current = hover >= 0 ? hover : focused >= 0 ? focused : pinned;
  const series = Array.from({ length: monthly ? 12 : 53 }, () =>
    streams.map(() => 0),
  );
  for (const r of rows) {
    const i = monthly
      ? Number(r.day.slice(5, 7)) - 1
      : Math.floor((days.indexOf(r.day) + 3) / 7);
    if (series[i]) series[i][r.stream]++;
  }
  const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0);
  const max = Math.max(...series.map(sum), 1);
  const date = (d: string) =>
    new Date(d + "T00:00:00Z").toLocaleDateString(vi ? "vi-VN" : "en-US", {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
  const months = vi
    ? "T1 T2 T3 T4 T5 T6 T7 T8 T9 T10 T11 T12".split(" ")
    : "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
  const range = (i: number) =>
    monthly
      ? months[i]
      : date(days[Math.max(0, i * 7 - 3)]) +
        " – " +
        date(days[Math.min(days.length - 1, i * 7 + 3)]);
  return (
    <section className="panel volume">
      <div className="between">
        <h2>{vi ? "Số đóng góp" : "Contribution volume"}</h2>
        <div className="view-switch">
          {[false, true].map((m) => (
            <button
              key={String(m)}
              aria-pressed={!flow && monthly === m}
              onClick={() => {
                show(-1);
                focusBar(-1);
                pin(-1);
                setFlow(false);
                setMonthly(m);
              }}
            >
              {m ? (vi ? "Tháng" : "Monthly") : vi ? "Tuần" : "Weekly"}
            </button>
          ))}
          <button aria-pressed={flow} onClick={() => setFlow(true)}>
            {vi ? "Luồng" : "Flow"}
          </button>
        </div>
      </div>
      {flow ? (
        <ContributionFlow rows={rows} vi={vi} />
      ) : (
        <>
          <div className="vol-key">
            {streams.map((s, i) => (
              <span key={i}>
                <i style={{ background: palette[i] }} />
                {s[+vi]}
                <b>
                  {current >= 0
                    ? series[current][i]
                    : sum(series.map((point) => point[i]))}
                </b>
              </span>
            ))}
          </div>
          <div className="volume-plot">
            {current >= 0 && (
              <output
                style={{
                  left:
                    Math.min(
                      80,
                      Math.max(20, ((current + 0.5) * 100) / series.length),
                    ) + "%",
                }}
              >
                {range(current)} · {sum(series[current])}
              </output>
            )}
            <div className="y-axis">
              {[max, Math.round(max / 2), 0].map((v, i) => (
                <span key={i}>{v}</span>
              ))}
            </div>
            {series.map((ns, i) => (
              <button
                key={i}
                className={current === i ? "lit" : ""}
                aria-label={range(i) + " · " + sum(ns)}
                aria-pressed={i === pinned}
                onClick={() => pin(pinned === i ? -1 : i)}
                onFocus={() => {
                  show(-1);
                  focusBar(i);
                }}
                onBlur={() => focusBar(-1)}
                // Scrolling a focused bar into view can move a different bar
                // under a stationary pointer. Only actual motion takes over.
                onMouseMove={() => show(i)}
                onMouseLeave={() => show(-1)}
                tabIndex={i === (pinned < 0 ? 0 : pinned) ? 0 : -1}
                onKeyDown={(e) => {
                  const step =
                    e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
                  if (step) {
                    e.preventDefault();
                    const j = Math.min(
                      series.length - 1,
                      Math.max(0, i + step),
                    );
                    e.currentTarget
                      .parentElement!.querySelectorAll("button")
                      [j].focus();
                  }
                }}
              >
                {ns.map((n, k) => (
                  <i
                    style={{
                      background: palette[k],
                      height: (n / max) * 100 + "%",
                    }}
                    key={k}
                  />
                ))}
              </button>
            ))}
          </div>
          <div className="month-axis">
            {months.map((m) => (
              <span key={m}>{m}</span>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
