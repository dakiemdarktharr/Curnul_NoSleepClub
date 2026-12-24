import { useState } from "react";
import {
  trialThresholds,
  type TrialReport,
  type TrialTarget,
} from "../shared/trials";
import "./trialTargets.css";

export function formatReduction(
  vi: boolean,
  value: number | null | undefined,
  met?: boolean | null,
) {
  if (value == null || met === null) return "—";
  const pct = value * 100;
  const target = trialThresholds.time;
  if (!(met ?? pct >= target) && Math.round(pct * 100) === target * 100)
    return "<" + target + "%";
  return (
    new Intl.NumberFormat(vi ? "vi-VN" : "en-US", {
      maximumFractionDigits: 2,
    }).format(pct) + "%"
  );
}

export function TrialTargets({
  vi,
  report,
}: {
  vi: boolean;
  report: TrialReport;
}) {
  const [method, choose] = useState<TrialTarget["method"]>("text");
  const t = (en: string, vn: string) => (vi ? vn : en);
  const targets = report.targets;
  if (report.stopped || report.completed !== report.total || !targets?.length)
    return null;
  const target = targets.find((v) => v.method === method);
  const row = report.scores.find(
    (v) => v.split === "evaluation" && v.method === method,
  );
  if (!target || !row || target.total !== row.total) return null;
  const title = t("Assisted review targets", "Ngưỡng duyệt có hỗ trợ");
  const labels = {
    detection: t("Changes detected", "Phát hiện thay đổi"),
    citation: t("Correct citations", "Trích dẫn đúng"),
    time: t("Reduction in total median time", "Mức giảm thời gian trung vị"),
  };
  const reduction = row.paired?.medianReduction;
  const display = (key: keyof typeof labels) => {
    if (target[key].met === null) return "—";
    if (key === "detection") return row.detected + "/" + row.important;
    if (key === "citation") return row.correctCitations + "/" + row.citations;
    return formatReduction(vi, reduction, target.time.met);
  };
  return (
    <section className="trial-targets" aria-label={title}>
      <div className="tt-head">
        <h3>
          {title} · {target.total} {t("cases", "ca")}
        </h3>
        <div
          className="view-switch"
          role="group"
          aria-label={t("Review aid", "Hỗ trợ duyệt")}
        >
          {targets.map((v) => (
            <button
              type="button"
              key={v.method}
              aria-pressed={method === v.method}
              onClick={() => choose(v.method)}
            >
              {v.method === "text" ? t("Text", "Văn bản") : t("Rules", "Luật")}
            </button>
          ))}
        </div>
      </div>
      <div className="tt-cards">
        {(["detection", "citation", "time"] as const).map((key) => {
          const { met } = target[key];
          return (
            <article key={key} data-target={key} data-result={String(met)}>
              <h4>{labels[key]}</h4>
              <strong>{display(key)}</strong>
              <div>
                <span>≥ {trialThresholds[key]}%</span>
                <b>
                  {met === null
                    ? t("Unknown", "Chưa đủ dữ liệu")
                    : met
                      ? t("Met", "Đạt")
                      : t("Below target", "Chưa đạt")}
                </b>
              </div>
            </article>
          );
        })}
      </div>
      <details>
        <summary>{t("Remove one case at a time", "Thử bỏ từng hồ sơ")}</summary>
        <table
          aria-label={t("Sensitivity to one case", "Ảnh hưởng của từng hồ sơ")}
        >
          <thead>
            <tr>
              <th scope="col">{t("Metric", "Chỉ số")}</th>
              <th scope="col">{t("Status changed", "Đổi trạng thái")}</th>
              <th scope="col">{t("Unknown", "Thiếu dữ liệu")}</th>
            </tr>
          </thead>
          <tbody>
            {(["detection", "citation", "time"] as const).map((key) => (
              <tr key={key}>
                <th scope="row">{labels[key]}</th>
                {[
                  target[key].changedOnOmission,
                  target[key].unknownOnOmission,
                ].map((n, i) => (
                  <td key={i}>
                    {n}/{target.total}
                    <span aria-hidden="true">
                      <i style={{ width: (100 * n) / target.total + "%" }} />
                    </span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          {t(
            "Each run removes the same case from every method. A switch to or from unknown counts as a status change. The two columns can overlap.",
            "Mỗi lượt bỏ cùng một hồ sơ ở mọi phương pháp. Chuyển sang hoặc từ trạng thái thiếu dữ liệu cũng tính là đổi trạng thái. Hai cột có thể trùng nhau.",
          )}
        </p>
        <p>
          {t(
            "Time compares total medians with manual review, including waits. These synthetic cases cannot establish pilot readiness. Check privacy and duplicate records separately.",
            "Thời gian so với trung vị duyệt thủ công, gồm cả thời gian chờ. Các ca giả lập chưa đủ để quyết định mở pilot. Cần kiểm tra riêng rò rỉ dữ liệu và ghi trùng.",
          )}
        </p>
      </details>
    </section>
  );
}
