import { useId, useLayoutEffect, useRef } from "react";
import "./profileTerrain.css";

type Props = {
  days: { day: string; month: number | null; column: number; row: number }[];
  weeks: number;
  selected: string;
  count: (day: string) => number;
  label: (day: string) => string;
  onSelect: (day: string) => void;
  onHover: (day: string) => void;
  vi: boolean;
};

// Top, front and right facets use the profile legend's five levels.
const shades = [
  ["#edf1ef", "#d0dbd6", "#b6c8c0"],
  ["#b1e9cd", "#79c69f", "#54a887"],
  ["#62ce9b", "#35ad7a", "#208862"],
  ["#1c9c6a", "#147953", "#0d5e44"],
  ["#07553d", "#063f31", "#032e23"],
];

export function ProfileTerrain({
  days,
  weeks,
  selected,
  count,
  label,
  onSelect,
  onHover,
  vi,
}: Props) {
  const viewport = useRef<HTMLDivElement>(null);
  const help = useId();
  const months = (
    vi
      ? "Th1 Th2 Th3 Th4 Th5 Th6 Th7 Th8 Th9 Th10 Th11 Th12"
      : "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec"
  ).split(" ");
  const weekdays = vi ? ["T2", "T4", "T6", "CN"] : ["Mon", "Wed", "Fri", "Sun"];
  const levels = days.map(({ day }) => Math.min(4, count(day)));
  const width = weeks * 18 + 110;
  const base = 24 + Math.max(0, ...levels) * 10;
  const height = base + weeks * 1.2 + 135;
  // Activity's grid has a one-based week and a header row above Monday.
  function position(week: number, weekday: number, rise = 0) {
    return {
      left: ((35 + week * 18 + (6 - weekday) * 9) / width) * 100 + "%",
      top: ((base + week * 1.2 + weekday * 14 - rise) / height) * 100 + "%",
    };
  }
  useLayoutEffect(() => {
    const scroller = viewport.current;
    const cell = scroller?.querySelector<HTMLButtonElement>(
      '[aria-pressed="true"]',
    );
    if (!scroller || !cell) return;
    function reveal() {
      if (!cell || !scroller) return;
      const left = cell.offsetLeft - scroller.scrollLeft;
      if (left < 8 || left + cell.offsetWidth > scroller.clientWidth - 8)
        scroller.scrollLeft =
          cell.offsetLeft + (cell.offsetWidth - scroller.clientWidth) / 2;
    }
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [selected]);

  function select(day: string) {
    onHover("");
    onSelect(day);
  }
  return (
    <div className="pt-scroll" ref={viewport} tabIndex={-1}>
      <div
        className="pt-chart"
        role="group"
        aria-label={vi ? "Kết quả từng ngày" : "Daily outcomes"}
        aria-describedby={help}
        style={{ aspectRatio: width + " / " + height }}
      >
        <span id={help} hidden>
          {vi
            ? "Mũi tên lên hoặc xuống để đổi ngày, trái hoặc phải để đổi tuần. Home và End đến đầu và cuối năm."
            : "Up or down moves one day. Left or right moves one week. Home and End go to the first and last days of the year."}
        </span>
        {weekdays.map((name, i) => (
          <span
            key={name}
            aria-hidden="true"
            className="pt-weekday"
            style={{ ...position(0, i * 2, -6), left: "3.15%" }}
          >
            {name}
          </span>
        ))}
        {days.map(
          ({ month, column }) =>
            month !== null && (
              <span
                key={month}
                className="pt-month"
                aria-hidden="true"
                style={position(column - 1, 7, -9)}
              >
                {months[month]}
              </span>
            ),
        )}
        {days.map(({ day, column, row }, i) => {
          const week = column - 1;
          const weekday = row - 2;
          const [top, front, side] = shades[levels[i]];
          const rise = 3 + levels[i] * 10;
          const active = day === selected;
          const description = label(day);
          return (
            <button
              type="button"
              key={day}
              className="pt-block"
              aria-label={description}
              title={description}
              aria-pressed={active}
              tabIndex={active ? 0 : -1}
              style={{
                ...position(week, weekday, rise),
                width: (25 / width) * 100 + "%",
                height: ((rise + 14) / height) * 100 + "%",
                zIndex: active ? weeks + 8 : week + weekday,
              }}
              onMouseEnter={() => onHover(day)}
              onMouseLeave={() => onHover("")}
              onClick={() => select(day)}
              onKeyDown={(event) => {
                const target: Record<string, number> = {
                  ArrowUp: i - 1,
                  ArrowDown: i + 1,
                  ArrowLeft: i - 7,
                  ArrowRight: i + 7,
                  Home: 0,
                  End: days.length - 1,
                };
                if (!Object.hasOwn(target, event.key)) return;
                event.preventDefault();
                const next = Math.max(
                  0,
                  Math.min(days.length - 1, target[event.key]),
                );
                select(days[next].day);
                viewport.current
                  ?.querySelectorAll("button")
                  [next]?.focus({ preventScroll: true });
              }}
            >
              <svg
                aria-hidden="true"
                viewBox={`0 0 25 ${rise + 14}`}
                preserveAspectRatio="none"
              >
                <path
                  fill={front}
                  d={`M0 12.5L16 13.6v${rise}L0 ${rise + 12.5}Z`}
                />
                <path
                  fill={side}
                  d={`M16 13.6L24 1.1v${rise}L16 ${rise + 13.6}Z`}
                />
                <path fill={top} d="M0 12.5L8 0L24 1.1L16 13.6Z" />
              </svg>
            </button>
          );
        })}
      </div>
    </div>
  );
}
