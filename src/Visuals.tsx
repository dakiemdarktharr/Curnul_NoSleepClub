import { useState } from "react";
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
export function Heat({
  rows,
  vi,
  pick,
}: {
  rows: Row[];
  vi: boolean;
  pick: (day: string) => void;
}) {
  const cal = makeCalendar(rows);
  const [tip, setTip] = useState("");
  const [focus, setFocus] = useState(357);
  const months = vi
    ? "Th1 Th2 Th3 Th4 Th5 Th6 Th7 Th8 Th9 Th10 Th11 Th12"
    : "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec";
  return (
    <>
      <div className="heat-scroll">
        <div className="heat">
          <div className="weekdays">
            {(vi ? ["T2", "T4", "T6", "CN"] : ["Mon", "Wed", "Fri", "Sun"]).map(
              (x) => (
                <span key={x}>{x}</span>
              ),
            )}
          </div>
          <div className="gridyear">
            {months.split(" ").map((m, i) => (
              <span
                key={m}
                style={{
                  gridRow: 1,
                  gridColumn:
                    Math.round(
                      (Date.UTC(2026, i, 1) - Date.UTC(2026, 0, 1)) / 604800000,
                    ) +
                    1 +
                    " / span 3",
                }}
              >
                {m}
              </span>
            ))}
            {cal.map(({ count, day }, i) => {
              const n = i + 3,
                label = day + " · " + count + (vi ? " kết quả" : " outcomes");
              return (
                <button
                  key={day}
                  disabled={day > today}
                  tabIndex={i === focus ? 0 : -1}
                  aria-label={label}
                  onKeyDown={(e) => {
                    let d = (
                      {
                        ArrowLeft: -7,
                        ArrowRight: 7,
                        ArrowUp: -1,
                        ArrowDown: 1,
                      } as Record<string, number>
                    )[e.key];
                    if (d) {
                      e.preventDefault();
                      const j = Math.min(357, Math.max(0, i + d));
                      setFocus(j);
                      e.currentTarget
                        .parentElement!.querySelectorAll("button")
                        [j].focus();
                    }
                  }}
                  onFocus={() => {
                    setFocus(i);
                    setTip(label);
                  }}
                  onBlur={() => setTip("")}
                  onMouseEnter={() => setTip(label)}
                  onMouseLeave={() => setTip("")}
                  onClick={() => pick(day)}
                  className={"cell l" + Math.min(5, Math.ceil(count * 0.72))}
                  style={{
                    gridRow: (n % 7) + 2,
                    gridColumn: Math.floor(n / 7) + 1,
                  }}
                />
              );
            })}
          </div>
        </div>
      </div>
      <div className="legend">
        <span>
          {tip ||
            (vi
              ? "Chọn một ngày để xem chi tiết"
              : "Select a day to see its activity")}
        </span>
        <div>
          {vi ? "Ít" : "Less"}
          {[0, 1, 2, 3, 4, 5].map((l) => (
            <i key={l} className={"cell l" + l} />
          ))}
          {vi ? "Nhiều" : "More"}
        </div>
      </div>
    </>
  );
}
