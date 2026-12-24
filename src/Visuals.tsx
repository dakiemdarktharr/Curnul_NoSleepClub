import { useState } from "react";
import "./terrain.css";
import { team, makeCalendar, today, type Row } from "./data";
import { people, type Person } from "./engine";
export function Avatar({
  person,
  size = 34,
}: {
  person: Person;
  size?: number;
}) {
  const i = people.indexOf(person),
    [name, , bg] = team[person],
    hair = ["#332622", "#292226", "#402627", "#15212b", "#703927"][i],
    skin = ["#eab389", "#eab582", "#f8bf94", "#d49167", "#fac8a3"][i];
  return (
    <svg
      width={size}
      height={size}
      aria-label={name}
      role="img"
      viewBox="0 0 40 40"
      style={{ borderRadius: "50%", flexShrink: 0, background: bg }}
    >
      {(i === 2 || i === 4) && (
        <path d="M8 20C6-3 35-2 32 20L36 36H6Z" fill={hair} />
      )}
      <path
        d="M3 41Q6 31 16 30H24Q35 31 37 41"
        fill={["#224374", "#753423", "#644795", "#194936", "#9d375f"][i]}
      />
      <path d="M16 24V31Q20 36 24 31V24" fill={skin} />
      <rect x="10" y="8" width="20" height="21" rx="10" fill={skin} />
      <path
        d={
          [
            "M10 20Q4 2 22 4L31 3Q34 9 30 19L27 12 14 14Z",
            "M10 20Q5 8 14 6Q30-3 31 17L27 14 26 10Q20 16 12 14Z",
            "M9 20Q7 3 20 4Q33 3 31 23L25 14 21 10Q20 16 11 16Z",
            "M10 19Q7 12 10 7Q21 1 29 7L30 19 26 12H14Z",
            "M9 20Q7 6 21 4Q35 5 30 22L25 12Q15 12 9 20",
          ][i]
        }
        fill={hair}
      />
      <path
        d="M15 18v1m10-1v1"
        stroke="#422515"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      <path
        d="M17 23q3 3 6 0"
        stroke="#a34b37"
        fill="none"
        strokeLinecap="round"
      />
      {i === 1 && (
        <path
          d="M11 17h7v4h-7zm11 0h7v4h-7zm-4 1h4"
          fill="none"
          stroke={hair}
        />
      )}
    </svg>
  );
}
export function Spark({ values, color }: { values: number[]; color: string }) {
  const y = (v: number) => 32 - (v / Math.max(...values, 1)) * 29;
  const path = values
    .map(
      (v, i) => (i ? "L" : "M") + (i * 96) / (values.length - 1) + " " + y(v),
    )
    .join(" ");
  const id = "spark" + color.slice(1);
  return (
    <svg aria-hidden="true" width="96" height="38" viewBox="0 0 96 38">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor={color} stopOpacity=".17" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={path + " L96 38 H0 Z"} fill={"url(#" + id + ")"} />
      <path
        d={path}
        stroke={color}
        fill="none"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}
const shades = [
  ["#46464b", "#37373c", "#2b2b2f"],
  ["#ffedcd", "#f0cda1", "#b78e6d"],
  ["#ffd295", "#f6ad6d", "#ba724b"],
  ["#ffaf64", "#f58a44", "#ba522b"],
  ["#ff8d48", "#f46b2e", "#b0411a"],
  ["#ff6b30", "#e84d18", "#a12d10"],
];
const geometry = {
  width: 999,
  height: 236,
  weekX: 17,
  weekY: 1.8,
  dayX: 14,
  dayY: 11,
  base: 60,
};
function position(week: number, weekday: number, z = 0) {
  const { width, height, weekX, weekY, dayX, dayY, base } = geometry;
  return {
    left: ((week * weekX + (6 - weekday) * dayX) / width) * 100 + "%",
    top: ((base + week * weekY + weekday * dayY - z) / height) * 100 + "%",
  };
}
function Block({ level, h }: { level: number; h: number }) {
  const [top, left, right] = shades[level];
  return (
    <svg
      width="100%"
      height="100%"
      aria-hidden="true"
      viewBox={`0 0 31 ${h + 13}`}
      preserveAspectRatio="none"
    >
      <path fill={left} d={`M1 10L16.5 11.65v${h}L1 ${h + 10}Z`} />
      <path fill={right} d={`M16.5 11.65L29 1.65v${h}L16.5 ${h + 11.65}Z`} />
      <path fill={top} d="M1 10L13.5 0L29 1.65L16.5 11.65Z" />
    </svg>
  );
}
export function Heat({
  rows,
  vi,
  pick,
  mode = "3d",
}: {
  rows: Row[];
  vi: boolean;
  pick: (day: string) => void;
  mode?: "2d" | "3d";
}) {
  const cal = makeCalendar(rows);
  const busy = cal.reduce((a, b) => (a.count >= b.count ? a : b));
  const activeDays = cal.filter((c) => c.count > 0).length;
  const last = cal.findIndex((c) => c.day === today);
  const [focus, setFocus] = useState(last);
  const [hover, setHover] = useState<number>();
  const [focused, setFocused] = useState(false);
  const active = hover ?? (focused ? focus : undefined);
  const current = cal[active ?? last];
  const date = new Intl.DateTimeFormat(vi ? "vi-VN" : "en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(current.day));
  const months = vi
    ? "Th1 Th2 Th3 Th4 Th5 Th6 Th7 Th8 Th9 Th10 Th11 Th12"
    : "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec";
  const spatial = mode === "3d";
  const { width, height } = geometry;
  return (
    <div className={`terrain terrain-${mode}`}>
      <dl className="calendar-facts">
        <div>
          <dt>{vi ? "Tổng kết quả" : "Total outcomes"}</dt>
          <dd>{cal.reduce((sum, d) => sum + d.count, 0)}</dd>
        </div>
        <div>
          <dt>{vi ? "Ngày hoạt động" : "Active days"}</dt>
          <dd>{activeDays}</dd>
        </div>
        <div>
          <dt>{vi ? "Cao điểm" : "Peak day"}</dt>
          <dd>
            {busy.count > 0 ? (
              <>
                {busy.count}{" "}
                <time dateTime={busy.day}>
                  {new Intl.DateTimeFormat(vi ? "vi-VN" : "en-US", {
                    month: "short",
                    day: "numeric",
                    timeZone: "UTC",
                  }).format(new Date(busy.day))}
                </time>
              </>
            ) : (
              "—"
            )}
          </dd>
        </div>
      </dl>
      <div className="terrain-chart">
        {months.split(" ").map((m, i) => {
          const week = Math.round(
            (Date.UTC(2026, i, 1) - Date.UTC(2026, 0, 1)) / 604800000,
          );
          return (
            <span
              className="terrain-month"
              key={m}
              style={
                spatial
                  ? position(week + 1, 7, -4)
                  : { gridColumn: week + 1 + " / span 3", gridRow: 8 }
              }
            >
              {m}
            </span>
          );
        })}
        {cal.map(({ count, day }, i) => {
          const n = i + 3,
            week = Math.floor(n / 7),
            weekday = n % 7;
          const h = 3 + Math.min(8, count) * 7;
          const level = Math.min(5, Math.ceil(count * 0.72));
          return (
            <button
              key={day}
              type="button"
              aria-label={day + " · " + count + (vi ? " kết quả" : " outcomes")}
              disabled={day > today}
              className={"terrain-date" + (active === i ? " is-active" : "")}
              tabIndex={i === focus ? 0 : -1}
              onKeyDown={(e) => {
                const offset = (
                  {
                    ArrowLeft: -7,
                    ArrowRight: 7,
                    ArrowUp: -1,
                    ArrowDown: 1,
                  } as Record<string, number>
                )[e.key];
                if (offset) {
                  e.preventDefault();
                  const next = Math.max(0, Math.min(last, i + offset));
                  setHover(undefined);
                  e.currentTarget
                    .parentElement!.querySelectorAll("button")
                    [next].focus();
                }
              }}
              onFocus={() => {
                setFocus(i);
                setFocused(true);
              }}
              onBlur={() => setFocused(false)}
              onMouseEnter={() => day <= today && setHover(i)}
              onMouseLeave={() => setHover(undefined)}
              onClick={() => pick(day)}
              style={
                spatial
                  ? {
                      ...position(week, weekday, h),
                      width: (31 / width) * 100 + "%",
                      height: ((h + 13) / height) * 100 + "%",
                      zIndex: active === i ? 70 : week + weekday,
                      animationDelay: week * 2 + weekday * 3 + "ms",
                    }
                  : {
                      gridColumn: week + 1,
                      gridRow: weekday + 1,
                      background: shades[level][0],
                    }
              }
            >
              {spatial && <Block level={level} h={h} />}
            </button>
          );
        })}
      </div>
      <div className="terrain-footer">
        <span>
          {date} ·{" "}
          <strong>
            {current.count}{" "}
            {vi ? "kết quả" : current.count === 1 ? "outcome" : "outcomes"}
          </strong>
        </span>
        <span className="terrain-scale">
          {vi ? "Ít" : "Less"}
          {shades.map(([color]) => (
            <i key={color} style={{ background: color }} />
          ))}
          {vi ? "Nhiều" : "More"}
        </span>
      </div>
    </div>
  );
}
