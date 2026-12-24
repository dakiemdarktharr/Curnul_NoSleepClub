import { useState } from "react";
import { people } from "./engine";
import { team, roles, streams, type Row } from "./data";
import { palette } from "./Dashboard";
import "./teamFlow.css";

export function TeamFlow({ vi, rows }: { vi: boolean; rows: Row[] }) {
  const [member, setMember] = useState("");
  const [grid, setGrid] = useState(false);
  const [focus, select] = useState(-1);
  const t = (en: string, vn: string) => (vi ? vn : en);
  const matrix = streams.map(() => roles.map(() => 0));
  for (const row of rows)
    if (!member || member === row.person) matrix[row.stream][row.role]++;
  const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0);
  const left = matrix.map(sum);
  const right = roles.map((_, j) => sum(matrix.map((row) => row[j])));
  const total = sum(left);
  const max = Math.max(1, ...matrix.flat());
  // Reserve one band per label. Both ends of every ribbon use the same scale.
  const scale = 46 / Math.max(1, ...left, ...right);
  const cursor = right.map((n, j) => 30 + j * 60 - (n * scale) / 2);
  const title = t("Verified contributions", "Đóng góp đã xác minh");
  const axes = [streams, roles];
  function side(k: number) {
    return (
      <div className="flow-side">
        {axes[k].map((name, i) => {
          const id = k * streams.length + i;
          const value = (k ? right : left)[i];
          const related =
            focus < 0 || id === focus
              ? value
              : focus < streams.length
                ? k
                  ? matrix[focus][i]
                  : null
                : k
                  ? null
                  : matrix[i][focus - streams.length];
          return (
            <button
              key={id}
              aria-pressed={focus === id}
              onClick={() => select(focus === id ? -1 : id)}
              style={{
                opacity: related === null ? 0.58 : 1,
                color: k ? "var(--snow)" : palette[i],
              }}
            >
              {name[+vi]}
              <b>{related ?? value}</b>
            </button>
          );
        })}
      </div>
    );
  }
  return (
    <section className="panel team-flow">
      <div className="flow-top">
        <h2>
          {title} <strong>{total}</strong>
        </h2>
        <select
          value={member}
          aria-label={t("Member", "Thành viên")}
          onChange={(e) => setMember(e.target.value)}
        >
          <option value="">{t("All members", "Tất cả thành viên")}</option>
          {people.map((p) => (
            <option key={p} value={p}>
              {team[p][0]}
            </option>
          ))}
        </select>
        <div className="view-switch">
          {[t("Flow", "Luồng"), t("Table", "Bảng")].map((name, i) => (
            <button
              key={i}
              aria-pressed={grid === !!i}
              onClick={() => {
                setGrid(!!i);
                select(-1);
              }}
            >
              {name}
            </button>
          ))}
        </div>
      </div>
      {grid ? (
        <div className="flow-scroll" tabIndex={0}>
          <table aria-label={title}>
            <thead>
              <tr>
                <th scope="col">{t("Workstream", "Nghiệp vụ")}</th>
                {roles.map((r) => (
                  <th scope="col" key={r[0]}>
                    {r[+vi]}
                  </th>
                ))}
                <th scope="col">Σ</th>
              </tr>
            </thead>
            <tbody>
              {matrix.map((line, i) => (
                <tr key={i}>
                  <th scope="row" style={{ color: palette[i] }}>
                    {streams[i][+vi]}
                  </th>
                  {line.map((n, j) => (
                    <td
                      key={j}
                      style={{
                        background: n
                          ? palette[i] +
                            Math.round(190 + (65 * n) / max).toString(16)
                          : undefined,
                        color: n > 0 ? "#111" : "white",
                      }}
                    >
                      {n}
                    </td>
                  ))}
                  <td>{left[i]}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">Σ</th>
                {right.map((n, j) => (
                  <td key={j}>{n}</td>
                ))}
                <td>{total}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      ) : (
        <div className="flow-display">
          {side(0)}
          <svg
            aria-hidden="true"
            viewBox="0 0 500 300"
            preserveAspectRatio="none"
          >
            {matrix.map((line, i) => {
              let start = 37.5 + i * 75 - (left[i] * scale) / 2;
              return line.map((n, j) => {
                if (!n) return null;
                const y = start,
                  z = cursor[j],
                  h = n * scale;
                start += h;
                cursor[j] += h;
                return (
                  <path
                    key={i + "-" + j}
                    fill={palette[i]}
                    stroke={n * scale < 1 ? palette[i] : "none"}
                    strokeWidth=".65"
                    opacity={
                      focus < 0
                        ? 0.76
                        : focus === i || focus === j + streams.length
                          ? 1
                          : 0.095
                    }
                    d={`M0 ${y} C245 ${y} 255 ${z} 500 ${z} v${h} C255 ${z + h} 245 ${y + h} 0 ${y + h}Z`}
                  >
                    <title>
                      {streams[i][+vi]} → {roles[j][+vi]} · {n}
                    </title>
                  </path>
                );
              });
            })}
          </svg>
          {side(1)}
        </div>
      )}
    </section>
  );
}
