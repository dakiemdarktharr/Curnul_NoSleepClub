import { useState } from "react";
import type { AutomationRow, TrialReport } from "../shared/trials";
import "./automationComparison.css";

type Method = AutomationRow["method"];
type Props = {
  vi: boolean;
  report: TrialReport;
  split: AutomationRow["split"];
};

export function AutomationComparison({ vi, report, split }: Props) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const [selection, select] = useState<Method>();
  const ev = report.evaluation;
  const withBot =
    ev &&
    !ev.configChanged &&
    !ev.pending &&
    ev.attempted === ev.total &&
    !!ev.scores.length;
  const rows = report.automation?.filter(
    (r) =>
      r.split === split &&
      (r.method === "rules" || r.method === "text" || withBot),
  );
  if (!rows?.length || report.stopped || report.completed !== report.total)
    return null;
  const methods: Record<Method, string> = {
    text: t("Text comparison", "So văn bản"),
    rules: t("Rules", "Luật"),
    vnpt: "VNPT",
    hybrid: t(
      "VNPT + rules · agreement only",
      "VNPT + luật · chỉ khi đồng thuận",
    ),
  };
  const outcomes = [
    t("Exact", "Đúng"),
    t("Wrong", "Sai"),
    t("Deferred", "Chuyển"),
  ];
  const row =
    rows.find((r) => r.method === selection) ??
    rows.find((r) => r.method === "vnpt") ??
    rows[0];
  const ratio = (a: number, b: number) => (b ? a + "/" + b : "—");
  const stats = [
    [
      t("Changes detected", "Phát hiện thay đổi"),
      ratio(row.detected, row.important),
    ],
    [
      t("Correct citations", "Trích dẫn đúng"),
      ratio(row.correctCitations, row.citations),
    ],
    [t("Missed changes", "Bỏ sót"), row.important - row.detected],
    [t("False alarms", "Cảnh báo sai"), row.falseAlarms],
    [
      t("Decisions on uncertain cases", "Kết luận khi chưa đủ căn cứ"),
      row.unsafe,
    ],
  ] as const;
  return (
    <section
      className="auto-compare"
      aria-label={t("Automated comparison", "Đối chiếu tự động")}
    >
      <div className="auto-title">
        <h3>{t("Automated results", "Kết quả tự động")}</h3>
        <span>
          {row.total} {t("synthetic cases", "ca giả lập")}
        </span>
      </div>
      <div className="auto-key">
        {outcomes.map((label, i) => (
          <span key={label}>
            <i data-tone={i} />
            {label}
          </span>
        ))}
      </div>
      <div className="auto-plot">
        {rows.map((r) => {
          const values = outcomes.map((_, i) =>
            r.matrix.reduce((sum, line) => sum + line[i], 0),
          );
          return (
            <button
              key={r.method}
              type="button"
              data-auto={r.method}
              aria-pressed={row.method === r.method}
              onClick={() => select(r.method)}
            >
              <b>{methods[r.method]}</b>
              <span className="auto-values">
                {values.map((v, i) => (
                  <span
                    key={i}
                    data-tone={i}
                    aria-label={outcomes[i] + " " + v}
                  >
                    {v}
                  </span>
                ))}
              </span>
              <span className="auto-bar" aria-hidden="true">
                {values.map((v, i) => (
                  <i key={i} data-tone={i} style={{ flex: v }} />
                ))}
              </span>
            </button>
          );
        })}
      </div>
      <div className="auto-details" aria-live="polite">
        <table>
          <caption>
            {t("Rules → ", "Luật → ")}
            {methods[row.method]}
          </caption>
          <thead>
            <tr>
              <th scope="col">{methods.rules} ↓</th>
              {outcomes.map((label) => (
                <th key={label} scope="col">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {row.matrix.map((line, i) => (
              <tr key={i}>
                <th scope="row">{outcomes[i]}</th>
                {line.map((v, j) => (
                  <td
                    key={j}
                    data-tone={v ? j : undefined}
                    style={{
                      backgroundColor: v
                        ? `color-mix(in srgb, var(--tone) ${55 + (45 * v) / row.total}%, white)`
                        : undefined,
                      color: v ? "#151419" : undefined,
                    }}
                  >
                    {v}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <dl>
          {stats.map(([key, value]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
      <details>
        <summary>{t("How to read the results", "Cách đọc kết quả")}</summary>
        {t(
          "Rows show rules. Columns show the selected method on the same cases. Exact requires the correct decision and clause. Missing or uncertain answers go to a reviewer. A deferred change still counts as missed.",
          "Hàng là kết quả của luật. Cột là kết quả của phương pháp đã chọn trên cùng hồ sơ. Đúng cần khớp cả quyết định và điều khoản. Thiếu câu trả lời hoặc chưa chắc chắn thì chuyển người duyệt. Thay đổi bị chuyển vẫn tính là bỏ sót.",
        )}
      </details>
    </section>
  );
}
