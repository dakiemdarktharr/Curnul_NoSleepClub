import { useState } from "react";
import { Timer } from "lucide-react";
import type { TrialMethod, TrialReport, TrialScore } from "../shared/trials";
import { decisionsFor, DecisionFields, SopCase } from "./SopCase";

type Props = {
  vi: boolean;
  report: TrialReport;
  busy: boolean;
  send: (action: string, fields: Record<string, unknown>) => void;
};

function methods(vi: boolean): Record<TrialMethod, string> {
  return {
    manual: vi ? "Thủ công" : "Manual",
    text: vi ? "So văn bản" : "Text comparison",
    rules: vi ? "Luật" : "Rules",
  };
}

function Summary({ vi, scores }: { vi: boolean; scores: TrialScore[] }) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const [rate, setRate] = useState("");
  const hourly = Number(rate);
  const hasRate = /^\d+$/.test(rate) && Number.isSafeInteger(hourly);
  const locale = vi ? "vi-VN" : "en-US";
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const unknown = t("Unknown", "Chưa biết");
  const elapsed = (ms: number | null) =>
    ms == null ? unknown : number.format(ms / 1000) + " s";
  const ratio = (n: number, d: number) => (d ? n + "/" + d : "—");
  return (
    <section className="panel ws-box ws-stack">
      <h2>{t("Comparison summary", "Kết quả so sánh")}</h2>
      <p>
        {t(
          "Final decisions are compared with locked labels. Timing includes waiting. Handoffs count explicit deferrals only, excluding timeouts. A dash means no eligible cases.",
          "Quyết định cuối được đối chiếu với nhãn đã khóa. Thời gian gồm cả lúc chờ. Số ca chuyển chỉ tính khi người duyệt chủ động chuyển, không tính ca được tiếp nhận do quá hạn. Dấu gạch ngang nghĩa là không có ca đủ điều kiện.",
        )}
      </p>
      <div className="ws-hint ws-stack">
        <label>
          {t("Hourly assumption (VND)", "Đơn giá giả định mỗi giờ (VND)")}
          <input
            inputMode="numeric"
            autoComplete="off"
            maxLength={16}
            value={rate}
            aria-invalid={!!rate && !hasRate}
            placeholder={t("Optional", "Không bắt buộc")}
            onChange={(e) => setRate(e.target.value)}
          />
        </label>
        {!!rate && !hasRate && (
          <small role="alert">
            {t(
              "Enter a nonnegative whole number in VND.",
              "Nhập số nguyên không âm theo VND.",
            )}
          </small>
        )}
        <small>
          {t(
            "This browser multiplies the mean elapsed hours per case by your assumption. The estimate includes waiting and does not measure labor or API charges. Actual cost is unknown.",
            "Trình duyệt nhân số giờ trung bình mỗi ca với đơn giá giả định. Con số này gồm cả thời gian chờ. Chi phí nhân công và phí API thực tế chưa biết.",
          )}
        </small>
      </div>
      {(["dev", "evaluation"] as const).map((split) => {
        const rows = scores.filter((s) => s.split === split);
        if (!rows.length) return null;
        const longest = Math.max(0, ...rows.map((s) => s.meanMs ?? 0));
        return (
          <div key={split} className="ws-stack">
            <h3>
              {split === "dev"
                ? t("Development cases", "Bộ phát triển")
                : t("Evaluation cases", "Bộ đánh giá")}
            </h3>
            <div className="trial-scores">
              {rows.map((s) => (
                <div
                  className="assessment-score"
                  key={s.method}
                  data-method={s.method}
                >
                  <div className="trial-mean">
                    <div className="trial-mean-title">
                      <b>{methods(vi)[s.method]}</b>
                      <span>
                        {s.completed}/{s.total} {t("completed", "hoàn tất")}
                      </span>
                    </div>
                    <span className="trial-mean-time">{elapsed(s.meanMs)}</span>
                    <span>{t("Mean per case", "Trung bình mỗi ca")}</span>
                    <div className="trial-bar" aria-hidden="true">
                      <div
                        style={{
                          width:
                            (s.meanMs != null && longest
                              ? (s.meanMs / longest) * 100
                              : 0) + "%",
                        }}
                      />
                    </div>
                  </div>
                  <dl>
                    <dt>{t("Median", "Trung vị")}</dt>
                    <dd>{elapsed(s.medianMs)}</dd>
                    <dt>P90</dt>
                    <dd>{elapsed(s.p90Ms)}</dd>
                    <dt>
                      {t("Estimated VND per case", "Ước tính VND mỗi ca")}
                    </dt>
                    <dd>
                      {hasRate && s.meanMs != null
                        ? number.format((s.meanMs / 3600000) * hourly)
                        : unknown}
                    </dd>
                    <dt>
                      {t(
                        "Important changes detected",
                        "Phát hiện thay đổi quan trọng",
                      )}
                    </dt>
                    <dd>{ratio(s.detected, s.important)}</dd>
                    <dt>{t("Missed changes", "Bỏ sót")}</dt>
                    <dd>{s.missed}</dd>
                    <dt>{t("False alarms", "Cảnh báo sai")}</dt>
                    <dd>{s.falseAlarms}</dd>
                    <dt>{t("Correct citations", "Trích dẫn đúng")}</dt>
                    <dd>{ratio(s.correctCitations, s.citations)}</dd>
                    <dt>
                      {t(
                        "Definitive despite uncertainty",
                        "Kết luận khi chưa đủ căn cứ",
                      )}
                    </dt>
                    <dd>{s.unsafe}</dd>
                    <dt>{t("Explicit handoffs", "Chủ động chuyển ca")}</dt>
                    <dd>{s.handoffs}</dd>
                  </dl>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </section>
  );
}

export default function TrialComparison({ vi, report, busy, send }: Props) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const { task, revision: trialRevision } = report;
  const decisions = decisionsFor(vi);
  const locale = vi ? "vi-VN" : "en-US";
  return (
    <div className="assessment ws-stack" aria-busy={busy}>
      <section className="panel ws-box ws-stack">
        <div className="ws-row">
          <h2>
            <Timer size={18} aria-hidden="true" />{" "}
            {t("Timed comparison", "So sánh có tính giờ")}
          </h2>
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => send("trialState", {})}
          >
            {t("Refresh comparison", "Tải lại so sánh")}
          </button>
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => send("assessment", {})}
          >
            {t("Back to SOP review", "Về đánh giá SOP")}
          </button>
        </div>
        <small>
          {t(
            "Synthetic rehearsal. Cases can be read in advance. These results cannot establish blind accuracy or staff productivity. No VNPT calls.",
            "Diễn tập với dữ liệu giả. Có thể đọc trước tình huống nên kết quả không chứng minh độ chính xác khi đánh giá kín hay năng suất nhân viên. Không gọi VNPT.",
          )}
        </small>
        <div className="assessment-progress" role="status">
          <div className="ws-row">
            <b>
              {report.completed}/{report.total} {t("completed", "hoàn tất")}
            </b>
            <span>
              {report.pending} {t("in progress", "đang xử lý")}
            </span>
            <span>
              {report.waiting} {t("waiting for pickup", "chờ người tiếp nhận")}
            </span>
          </div>
          <progress
            aria-label={t("Completed comparisons", "Lượt đã hoàn tất")}
            max={report.total || 1}
            value={report.completed}
          />
        </div>
        {!task && !report.scores.length && (
          <>
            <p>
              {t(
                "Each case is reviewed three ways. You can only take a case you have neither labeled nor handled in this comparison. Results appear when all decisions are in.",
                "Mỗi ca được duyệt theo ba cách. Bạn chỉ nhận được ca chưa từng gán nhãn và chưa xử lý trong bài so sánh này. Có đủ quyết định mới xem được kết quả.",
              )}
            </p>
            <small>
              {t(
                "Time runs from the first assignment, even while you are away. After 24 hours another eligible reviewer may take over without resetting the clock.",
                "Thời gian tính từ lần giao đầu tiên, kể cả khi bạn rời trang. Sau 24 giờ, người duyệt khác đủ điều kiện có thể tiếp nhận. Thời gian vẫn tính từ đầu.",
              )}
            </small>
            <div className="ws-row">
              {report.canStart && (
                <button
                  type="button"
                  disabled={busy}
                  className="btn primary"
                  onClick={() =>
                    send("startTrial", {
                      trialRevision,
                      sequence: report.sequence,
                    })
                  }
                >
                  {t("Start next case", "Bắt đầu ca tiếp theo")}
                </button>
              )}
              {report.canTake && (
                <button
                  type="button"
                  disabled={busy}
                  className="btn"
                  onClick={() =>
                    send("takeTrial", {
                      trialRevision,
                      sequence: report.sequence,
                    })
                  }
                >
                  {t("Take deferred case", "Nhận ca đã chuyển")}
                </button>
              )}
              {!report.canStart && !report.canTake && (
                <small>
                  {t(
                    "No eligible case for you now. Ask a reviewer who has not seen the remaining cases to join.",
                    "Bạn chưa có ca phù hợp. Hãy mời người duyệt chưa tiếp xúc với các ca còn lại tham gia.",
                  )}
                </small>
              )}
            </div>
          </>
        )}
      </section>
      {task && (
        <section className="panel ws-box ws-stack">
          <div className="ws-row">
            <h3>
              {task.id} · {new Intl.NumberFormat(locale).format(task.amount)}{" "}
              VND
            </h3>
            <span className="assessment-mode">{methods(vi)[task.method]}</span>
            {task.handoff && (
              <span className="assessment-state">
                {t("Second review", "Lượt duyệt thứ hai")}
              </span>
            )}
          </div>
          <small>
            {t("Timing started", "Bắt đầu tính giờ")} ·{" "}
            <time dateTime={new Date(task.startedAt).toISOString()}>
              {new Date(task.startedAt).toLocaleString(locale)}
            </time>{" "}
            ·{" "}
            {t(
              "Time keeps running while you are away. Another reviewer can take over 24 hours after you claim the case.",
              "Thời gian vẫn chạy khi bạn rời trang. Sau 24 giờ kể từ lúc bạn nhận ca, người duyệt khác có thể tiếp nhận.",
            )}
          </small>
          <SopCase vi={vi} current={task} />
          {task.hint !== undefined && (
            <p className="ws-hint">
              <b>{t("Method hint", "Gợi ý của phương pháp")}</b> ·{" "}
              {task.hint
                ? decisions[task.hint.decision] + " · §" + task.hint.clause
                : t(
                    "No conclusion. Review the clauses yourself.",
                    "Chưa có kết luận. Hãy tự đối chiếu các điều khoản.",
                  )}
            </p>
          )}
          <form
            className="ws-stack"
            key={JSON.stringify([task.token, trialRevision])}
            onSubmit={(e) => {
              e.preventDefault();
              const fields = new FormData(e.currentTarget);
              const decision = fields.get("decision");
              const clause = Number(fields.get("clause"));
              if (
                busy ||
                typeof decision !== "string" ||
                !Object.hasOwn(decisions, decision) ||
                ![1, 2, 3].includes(clause)
              )
                return;
              send("submitTrial", {
                trialRevision,
                token: task.token,
                decision,
                clause,
              });
            }}
          >
            <DecisionFields vi={vi} busy={busy} />
            <div className="ws-row">
              <button className="btn primary" type="submit" disabled={busy}>
                {t("Submit decision", "Gửi quyết định")}
              </button>
              {!task.handoff && (
                <button
                  className="btn"
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    send("submitTrial", {
                      trialRevision,
                      token: task.token,
                      defer: true,
                    })
                  }
                >
                  {t("Defer to another reviewer", "Chuyển người duyệt khác")}
                </button>
              )}
            </div>
            {!task.handoff && (
              <small>
                {t(
                  "Deferring sends the case to a different reviewer who has not handled it here. Waiting time counts.",
                  "Khi chuyển ca, một người khác chưa xử lý tình huống này trong bài so sánh sẽ tiếp nhận. Thời gian chờ vẫn được tính.",
                )}
              </small>
            )}
          </form>
        </section>
      )}
      {!!report.scores.length && <Summary vi={vi} scores={report.scores} />}
    </div>
  );
}
