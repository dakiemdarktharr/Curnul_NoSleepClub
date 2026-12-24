import { useState } from "react";
import type { TrialReport, TrialScore } from "../shared/trials";

type Props = {
  vi: boolean;
  busy: boolean;
  send: (action: string, fields: Record<string, unknown>) => void;
  split: TrialScore["split"];
  report: TrialReport;
};

export function EvaluationMetrics({ vi, busy, send, split, report }: Props) {
  const ev = report.evaluation!;
  const { invoice, total } = ev;
  const timing = ev.timing?.find((row) => row.split === split);
  const [amount, setAmount] = useState(invoice?.totalVnd.toString() ?? "");
  const [count, setCount] = useState(invoice?.billed.toString() ?? "");
  const t = (en: string, vn: string) => (vi ? vn : en);
  const n = new Intl.NumberFormat(vi ? "vi-VN" : "en-US", {
    maximumFractionDigits: 2,
  });
  const ms = (v: number | null) => (v === null ? "—" : n.format(v) + " ms");
  const money = (v: number) => n.format(v) + " VND";
  const billed = Number(count),
    totalVnd = Number(amount);
  const valid =
    /^\d{1,13}$/.test(amount) &&
    totalVnd <= 1e12 &&
    /^\d{1,2}$/.test(count) &&
    billed <= total &&
    (billed > 0 || totalVnd === 0);
  const changed =
    !invoice || invoice.billed !== billed || invoice.totalVnd !== totalVnd;
  return (
    <>
      {timing && (
        <article className="provider-time">
          <div className="pair-title">
            <b>{t("Bot request latency", "Độ trễ gọi bot")}</b>
            <span>
              {timing.measured}/{timing.total} {t("timed", "có số đo")}
            </span>
          </div>
          <div className="pair-track" aria-hidden="true">
            <i
              style={{
                width:
                  ((timing.measured - timing.failedMeasured) * 100) /
                    timing.total +
                  "%",
              }}
            />
            <i
              style={{
                width:
                  ((timing.total - timing.measured) * 100) / timing.total + "%",
              }}
            />
            <i
              style={{
                width: (timing.failedMeasured * 100) / timing.total + "%",
              }}
            />
          </div>
          <div className="pair-key">
            <span>
              {t("Timed answers", "Đáp án có số đo")}{" "}
              <b>{timing.measured - timing.failedMeasured}</b>
            </span>
            <span>
              {t("Untimed", "Thiếu số đo")}{" "}
              <b>{timing.total - timing.measured}</b>
            </span>
            <span>
              {t("Timed errors", "Lỗi có số đo")} <b>{timing.failedMeasured}</b>
            </span>
          </div>
          <dl>
            <dt>{t("Median", "Trung vị")}</dt>
            <dd>{ms(timing.medianMs)}</dd>
            <dt>P90</dt>
            <dd>{ms(timing.p90Ms)}</dd>
          </dl>
        </article>
      )}
      <article className="provider-bill">
        <div className="pair-title">
          <b>{t("VNPT statement", "Bảng kê VNPT")}</b>
          <span>
            {t("Full batch", "Cả lô")} · {total}
          </span>
        </div>
        <div role="status">
          {invoice
            ? money(invoice.totalVnd)
            : t("Not reconciled", "Chưa đối soát")}
        </div>
        {invoice && (
          <dl>
            <dt>{t("Billed requests", "Lượt tính phí")}</dt>
            <dd>
              {invoice.billed}/{total}
            </dd>
            <dt>{t("Per case", "Mỗi hồ sơ")}</dt>
            <dd>{money(invoice.totalVnd / total)}</dd>
            <dt>{t("Per billed request", "Mỗi lượt tính phí")}</dt>
            <dd>
              {invoice.billed ? money(invoice.totalVnd / invoice.billed) : "—"}
            </dd>
            <dt>{t("Owner entry", "Chủ nhóm nhập")}</dt>
            <dd>v{invoice.revision}</dd>
          </dl>
        )}
        <details>
          <summary>{t("Enter batch charges", "Nhập phí cả lô")}</summary>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (valid && changed && !busy)
                send("saveEvaluationInvoice", {
                  trialRevision: report.revision,
                  revision: invoice?.revision ?? 0,
                  totalVnd,
                  billed,
                });
            }}
          >
            <label>
              {t("Billed requests (0–30)", "Lượt tính phí (0–30)")}
              <input
                disabled={busy}
                inputMode="numeric"
                value={count}
                onChange={(e) => setCount(e.target.value)}
              />
            </label>
            <label>
              {t("Batch total (VND)", "Tổng tiền cả lô (VND)")}
              <input
                disabled={busy}
                inputMode="numeric"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </label>
            {count && amount && !valid && (
              <span role="alert">
                {t(
                  "Use whole numbers up to 30 requests and 1 trillion VND. Zero requests require zero cost.",
                  "Nhập số nguyên tối đa 30 lượt và 1 nghìn tỷ đồng. Nếu không tính phí lượt nào, nhập 0 đồng.",
                )}
              </span>
            )}
            <button
              className="btn"
              type="submit"
              disabled={busy || !valid || !changed}
            >
              {t("Save batch charges", "Lưu phí cả lô")}
            </button>
          </form>
        </details>
      </article>
    </>
  );
}
