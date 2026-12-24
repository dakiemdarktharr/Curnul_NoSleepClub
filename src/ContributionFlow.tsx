import { useState } from "react";
import { roles, streams, type Row } from "./data";
import "./contributionFlow.css";

const colors = ["#ff763f", "#b8a7fc", "#d4e99b", "#ffe3c6"];
const height = 268;
type Selection = { side: "stream" | "role"; index: number };

function layout(totals: number[], unit: number) {
  const nodes = totals
    .map((total, index) => ({ total, index, size: total * unit }))
    .filter(({ total }) => total > 0);
  // Reserve a full button even when a category has just one contribution.
  const used = nodes.reduce((sum, node) => sum + Math.max(40, node.size), 0);
  const gap = (height - used) / nodes.length;
  let y = gap / 2;
  return nodes.map((node) => {
    const slot = Math.max(40, node.size);
    const center = y + slot / 2;
    y += slot + gap;
    return { ...node, center, top: center - node.size / 2 };
  });
}

export function ContributionFlow({ rows, vi }: { rows: Row[]; vi: boolean }) {
  const [selection, setSelection] = useState<Selection | null>(null);
  if (!rows.length) {
    return (
      <div className="contribution-flow empty-flow">
        {vi ? "Chưa có đóng góp" : "No contributions"}
      </div>
    );
  }

  const counts = streams.map(() => roles.map(() => 0));
  const sources = streams.map(() => 0);
  const targets = roles.map(() => 0);
  for (const { stream, role } of rows) {
    counts[stream][role]++;
    sources[stream]++;
    targets[role]++;
  }

  // Both columns use the same pixels per contribution.
  const unit = Math.min(
    ...[sources, targets].map((totals) => {
      const active = totals.filter(Boolean);
      let space = height - 12 * active.length;
      let remaining = rows.length;
      for (const count of active.sort((a, b) => a - b)) {
        if ((count * space) / remaining >= 40) break;
        remaining -= count;
        space -= 40;
      }
      return space / remaining;
    }),
  );
  const left = layout(sources, unit);
  const right = layout(targets, unit);
  const selected =
    selection &&
    (selection.side === "stream" ? sources : targets)[selection.index]
      ? selection
      : null;
  const ends = targets.map(() => 0);
  const bands = left.flatMap((source) => {
    let start = source.top;
    return right.map((target) => {
      const count = counts[source.index][target.index];
      if (!count) return null;
      const size = count * unit;
      const end = target.top + ends[target.index];
      const d = `M0 ${start} C55 ${start} 45 ${end} 100 ${end} v${size} C45 ${end + size} 55 ${start + size} 0 ${start + size}Z`;
      start += size;
      ends[target.index] += size;
      const lit =
        !selected ||
        selected.index ===
          (selected.side === "stream" ? source.index : target.index);
      return (
        <path
          key={`${source.index}-${target.index}`}
          d={d}
          fill={colors[source.index]}
          opacity={lit ? (selected ? 0.94 : 0.63) : 0.09}
        >
          <title>
            {streams[source.index][+vi]} → {roles[target.index][+vi]} · {count}
          </title>
        </path>
      );
    });
  });

  function column(side: Selection["side"]) {
    const source = side === "stream";
    return (
      <div className={`flow-column ${side}`}>
        {(source ? left : right).map(({ index, total, center, size }) => {
          const pressed = selected?.side === side && selected.index === index;
          const count =
            !selected || selected.side === side
              ? total
              : source
                ? counts[index][selected.index]
                : counts[selected.index][index];
          const name = (source ? streams : roles)[index][+vi];
          const short = source
            ? index === 2 && vi
              ? "Rủi ro"
              : name
            : name.replace("Người ", "");
          return (
            <button
              key={index}
              type="button"
              aria-pressed={pressed}
              aria-label={`${name} · ${count}`}
              style={{ top: center }}
              onClick={() => setSelection(pressed ? null : { side, index })}
            >
              <span>{short}</span>
              <strong>{count}</strong>
              <i
                aria-hidden
                style={{
                  height: Math.max(2, size),
                  background: source ? colors[index] : "#f6f4ef",
                }}
              />
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div
      className="contribution-flow"
      role="group"
      aria-label={vi ? "Nghiệp vụ theo vai trò" : "Workstreams by role"}
      onKeyDown={(event) => {
        if (event.key === "Escape") setSelection(null);
      }}
    >
      {column("stream")}
      <svg aria-hidden viewBox={`0 0 100 ${height}`} preserveAspectRatio="none">
        {bands}
      </svg>
      {column("role")}
      <output aria-live="polite" aria-atomic="true">
        {selected
          ? (selected.side === "stream" ? roles : streams)
              .map((name, i) => {
                const n =
                  selected.side === "stream"
                    ? counts[selected.index][i]
                    : counts[i][selected.index];
                return name[+vi] + " " + n;
              })
              .join(", ")
          : (vi ? "Tổng " : "Total ") + rows.length}
      </output>
    </div>
  );
}
