import { TrialTargets, formatReduction } from "./TrialTargets";
import { AutomationComparison } from "./AutomationComparison";
import { EvaluationMetrics } from "./EvaluationMetrics";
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

function Summary({ vi, report, busy, send }: Props) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const [rate, setRate] = useState("");
  const [split, setSplit] = useState<TrialScore["split"]>("evaluation");
  const ev = report.evaluation;
  const rows = report.scores.filter((s) => s.split === split);
  const legacy = report.legacy || report.releasedAt == null;
  const mainTime = (s: TrialScore) => (legacy ? s.meanMs : s.totalMeanMs);
  const longest = Math.max(0, ...rows.map((s) => mainTime(s) ?? 0));
  const width = (value: number | null) =>
    (value != null && longest ? (value / longest) * 100 : 0) + "%";
  const hourly = Number(rate);
  const hasRate = /^\d+$/.test(rate) && Number.isSafeInteger(hourly);
  const number = new Intl.NumberFormat(vi ? "vi-VN" : "en-US", {
    maximumFractionDigits: 2,
  });
  const unknown = t("Unknown", "Chưa biết");
  const elapsed = (ms: number | null) =>
    ms == null ? unknown : number.format(ms / 1000) + " s";
  const ratio = (n: number, d: number) => (d ? n + "/" + d : "—");
  return (
    <section className="panel ws-box ws-stack">
      <div className="ws-row">
        <h2>{t("Comparison summary", "Kết quả so sánh")}</h2>
        {(["evaluation", "dev"] as const).map((key) => (
          <button
            type="button"
            className="ws-choice"
            key={key}
            aria-pressed={split === key}
            onClick={() => setSplit(key)}
          >
            {key === "dev"
              ? t("Development cases", "Bộ phát triển")
              : t("Evaluation cases", "Bộ đánh giá")}
          </button>
        ))}
      </div>
      {split === "evaluation" && <TrialTargets vi={vi} report={report} />}
      <AutomationComparison vi={vi} report={report} split={split} />
      <div className="ws-row trial-toolbar">
        <div className="trial-key">
          {!legacy && <span>{t("Initial queue", "Chờ nhận ca")}</span>}
          <span>
            {t("First pickup to decision", "Từ lần nhận đầu đến quyết định")}
          </span>
        </div>
        {!legacy && (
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
        )}
      </div>
      {!!rate && !hasRate && (
        <small role="alert">
          {t(
            "Enter a nonnegative whole number in VND.",
            "Nhập số nguyên không âm theo VND.",
          )}
        </small>
      )}
      {ev && (
        <section className="trial-pairs">
          <h3>
            VNPT · {ev.attempted}/{ev.total} · {t("Failed", "Lỗi")} {ev.failed}
          </h3>
          {ev.configChanged ? (
            <span role="alert">
              {t(
                "Batch paused. Ask an administrator to check the bot settings and response validation version. Do not resend cases.",
                "Đã tạm dừng lô. Nhờ quản trị viên kiểm tra cấu hình bot và phiên bản kiểm tra phản hồi. Không gửi lại các ca đã thử.",
              )}
            </span>
          ) : ev.pending ? (
            <span role="status">
              {t(
                "Awaiting result. Refresh after one minute.",
                "Chờ kết quả. Tải lại sau một phút.",
              )}
            </span>
          ) : (
            ev.attempted < ev.total && (
              <button
                className="btn"
                type="button"
                disabled={busy}
                onClick={() => {
                  if (
                    window.confirm(
                      t(
                        "Send one synthetic SOP pair and amount to VNPT? This may incur charges. Each case gets one attempt.",
                        "Gửi một cặp SOP giả lập và số tiền đến VNPT? Có thể phát sinh phí. Mỗi ca chỉ được gửi một lần.",
                      ),
                    )
                  )
                    send("evaluateCase", {
                      trialRevision: report.revision,
                      expected: ev.attempted,
                    });
                }}
              >
                {t(
                  "Send next synthetic case · 1/min",
                  "Gửi ca giả lập tiếp theo · 1/phút",
                )}
              </button>
            )
          )}
          {!!ev.scores.length && !ev.configChanged && (
            <EvaluationMetrics
              key={report.revision + "/" + (ev.invoice?.revision ?? 0)}
              report={report}
              vi={vi}
              busy={busy}
              send={send}
              split={split}
            />
          )}
          {!ev.configChanged &&
            ev.scores
              .filter(
                (s) =>
                  s.split === split &&
                  !report.automation?.some(
                    (r) => r.method === s.method && r.split === split,
                  ),
              )
              .map((s) => (
                <article key={s.method}>
                  <div className="pair-title">
                    <b>
                      {s.method === "vnpt"
                        ? "VNPT"
                        : t(
                            "VNPT + rules · agreement only",
                            "VNPT + luật · chỉ khi đồng thuận",
                          )}
                    </b>
                    <span>
                      {s.total} {t("cases", "ca")}
                    </span>
                  </div>
                  <dl>
                    <dt>
                      {t(
                        "Important changes detected",
                        "Phát hiện thay đổi quan trọng",
                      )}
                    </dt>
                    <dd>{ratio(s.detected, s.important)}</dd>
                    <dt>{t("Correct citations", "Trích dẫn đúng")}</dt>
                    <dd>{ratio(s.correctCitations, s.citations)}</dd>
                    <dt>{t("Missed", "Bỏ sót")}</dt>
                    <dd>{s.missed}</dd>
                    <dt>{t("False alarms", "Cảnh báo sai")}</dt>
                    <dd>{s.falseAlarms}</dd>
                    <dt>{t("Deferred", "Chuyển người duyệt")}</dt>
                    <dd>{s.deferred}</dd>
                  </dl>
                </article>
              ))}
        </section>
      )}
      <section className="trial-pairs">
        <h3>
          {t("Same cases vs manual review", "Cùng hồ sơ so với duyệt thủ công")}
        </h3>
        {rows.map(({ paired: p, method, total }) => {
          if (!p) return null;
          const bins = [
            [p.faster, t("Faster", "Nhanh hơn")],
            [p.tied, t("Tied", "Bằng nhau")],
            [p.slower, t("Slower", "Chậm hơn")],
          ] as const;
          return (
            <article key={method} data-pair={method}>
              <div className="pair-title">
                <b>{methods(vi)[method]}</b>
                <span>
                  {total} {t("cases", "ca")}
                </span>
              </div>
              {!legacy && (
                <>
                  <div className="pair-track" aria-hidden="true">
                    {bins.map(([n, label]) => (
                      <i
                        key={label}
                        style={{ width: ((n ?? 0) / total) * 100 + "%" }}
                      />
                    ))}
                  </div>
                  <div className="pair-key">
                    {bins.map(([n, label]) => (
                      <span key={label}>
                        {label} <b>{n ?? "—"}</b>
                      </span>
                    ))}
                  </div>
                </>
              )}
              <dl>
                {!legacy && (
                  <>
                    <dt>
                      {t(
                        "Median time reduction",
                        "Mức giảm thời gian trung vị",
                      )}
                    </dt>
                    <dd>
                      {formatReduction(
                        vi,
                        p.medianReduction,
                        split === "evaluation"
                          ? report.targets?.find((t) => t.method === method)
                              ?.time.met
                          : undefined,
                      )}
                    </dd>
                    <dt>
                      {t(
                        "Median saved per pair",
                        "Trung vị thời gian tiết kiệm mỗi cặp",
                      )}
                    </dt>
                    <dd>
                      {p.medianSavingMs == null
                        ? "—"
                        : number.format(p.medianSavingMs) + " ms"}
                    </dd>
                  </>
                )}
                <dt>{t("Wrong → correct", "Sai → đúng")}</dt>
                <dd>{p.improved}</dd>
                <dt>{t("Correct → wrong", "Đúng → sai")}</dt>
                <dd>{p.regressed}</dd>
              </dl>
            </article>
          );
        })}
      </section>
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
              <span className="trial-mean-time">{elapsed(mainTime(s))}</span>
              <span>
                {legacy
                  ? t("Mean from first pickup", "Trung bình từ lúc nhận ca")
                  : t(
                      "Mean from batch release",
                      "Trung bình từ khi mở hàng đợi",
                    )}
              </span>
              <div className="trial-bar" aria-hidden="true">
                {mainTime(s) != null && (
                  <>
                    {!legacy && (
                      <div
                        className="trial-queue"
                        style={{ width: width(s.queueMeanMs) }}
                      />
                    )}
                    <div style={{ width: width(s.meanMs) }} />
                  </>
                )}
              </div>
            </div>
            <dl>
              {!legacy && (
                <>
                  <dt>{t("Mean queue wait", "Chờ nhận trung bình")}</dt>
                  <dd>{elapsed(s.queueMeanMs)}</dd>
                  <dt>{t("Mean after pickup", "TB từ lúc nhận")}</dt>
                  <dd>{elapsed(s.meanMs)}</dd>
                  <dt>{t("Total median", "Trung vị tổng")}</dt>
                  <dd>{elapsed(s.totalMedianMs)}</dd>
                  <dt>{t("Total P90", "P90 tổng")}</dt>
                  <dd>{elapsed(s.totalP90Ms)}</dd>
                </>
              )}
              <dt>{t("Median after pickup", "Trung vị từ lúc nhận")}</dt>
              <dd>{elapsed(s.medianMs)}</dd>
              <dt>{t("P90 after pickup", "P90 từ lúc nhận")}</dt>
              <dd>{elapsed(s.p90Ms)}</dd>
              <dt>{t("Estimated VND per case", "Ước tính VND mỗi ca")}</dt>
              <dd>
                {!legacy && hasRate && s.totalMeanMs != null
                  ? number.format((s.totalMeanMs / 3600000) * hourly)
                  : unknown}
              </dd>
              <dt>{t("Explicit handoffs", "Chủ động chuyển ca")}</dt>
              <dd>{s.handoffs}</dd>
              <dt>{t("Mean handoff wait", "Chờ chuyển trung bình")}</dt>
              <dd>{s.handoffs ? elapsed(s.handoffWaitMeanMs) : "—"}</dd>
              <dt>{t("Reassigned cases", "Ca được giao lại")}</dt>
              <dd>{s.reassignments}</dd>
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
            </dl>
          </div>
        ))}
      </div>
      <details className="trial-notes">
        <summary>{t("How to read the results", "Cách đọc kết quả")}</summary>
        <p>
          {t(
            "A correct case matches both the locked decision and clause. Median reduction compares the two total-time medians and is undefined for a zero manual median. Time saved is the median of manual minus assisted time on each case. Negative values mean a slowdown.",
            "Ca đúng phải khớp cả quyết định và điều khoản đã khóa. Mức giảm so hai trung vị tổng thời gian và không tính được nếu trung vị thủ công bằng 0. Thời gian tiết kiệm lấy trung vị của từng hiệu số thủ công trừ có hỗ trợ. Số âm nghĩa là chậm hơn.",
          )}
        </p>
        <p>
          {t(
            "Total time runs from batch release to the final decision. It includes the initial queue and later waits. Staffing and pickup order affect this comparison.",
            "Tổng thời gian tính từ khi mở hàng đợi đến quyết định cuối, gồm cả chờ nhận và chờ bàn giao. Số người sẵn sàng và thứ tự nhận ca ảnh hưởng đến kết quả.",
          )}
        </p>
        <p>
          {t(
            "Handoff wait covers explicit deferrals only. Reassigned cases count those taken over after a timeout or loss of access. Decisions are compared with the locked labels. A dash means no eligible cases.",
            "Chờ chuyển ca chỉ tính các lần chủ động chuyển. Ca được giao lại gồm những ca có người tiếp nhận sau khi quá hạn hoặc mất quyền. Quyết định được so với nhãn đã khóa. Dấu gạch ngang nghĩa là không có ca đủ điều kiện.",
          )}
        </p>
        <p>
          {t(
            "Your hourly assumption stays in this browser. Multiplying it by the mean total hours per case gives a time equivalent including waiting. Actual labor and API costs are unknown.",
            "Đơn giá giả định chỉ dùng trong trình duyệt. Nhân đơn giá với tổng số giờ trung bình mỗi ca để quy đổi cả thời gian chờ. Chi phí nhân công và phí API thực tế chưa biết.",
          )}
        </p>
      </details>
    </section>
  );
}

function reasons(vi: boolean) {
  return vi
    ? {
        critical: "Lỗi nghiêm trọng",
        privacy: "Dữ liệu nhạy cảm",
        duplicate: "Tính trùng",
        unsafe: "Quyết định cuối không an toàn",
      }
    : {
        critical: "Severe error",
        privacy: "Sensitive data",
        duplicate: "Double counting",
        unsafe: "Unsafe final decision",
      };
}

function StopControl({ vi, report, busy, send }: Props) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const [reason, setReason] = useState("");
  const labels = reasons(vi);
  const choices = ["critical", "privacy", "duplicate"] as const;
  const selected = choices.find((choice) => choice === reason);
  return (
    <div className="ws-row trial-stop-control">
      <label>
        {t("Stop reason", "Lý do dừng")}
        <select
          aria-label={t("Stop reason", "Lý do dừng")}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          disabled={busy}
        >
          <option value="">{t("Choose a reason", "Chọn lý do")}</option>
          {choices.map((key) => (
            <option key={key} value={key}>
              {labels[key]}
            </option>
          ))}
        </select>
      </label>
      <button
        className="btn ws-danger"
        type="button"
        disabled={busy || !selected}
        onClick={() => {
          if (busy || !selected || !report.canStop || report.stopped) return;
          if (
            window.confirm(
              t(
                "Stop this comparison permanently? This run cannot resume.",
                "Dừng hẳn đợt so sánh này? Bạn sẽ không thể tiếp tục đợt này.",
              ) +
                "\n\n" +
                labels[selected],
            )
          ) {
            setReason("");
            send("stopTrials", {
              trialRevision: report.revision,
              releasedAt: report.releasedAt,
              reason: selected,
            });
          }
        }}
      >
        {t("Stop comparison", "Dừng so sánh")}
      </button>
    </div>
  );
}

export default function TrialComparison({ vi, report, busy, send }: Props) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const { releasedAt, revision: trialRevision, legacy } = report;
  const waitingForRelease = releasedAt == null && !legacy;
  const task = waitingForRelease ? undefined : report.task;
  const decisions = decisionsFor(vi);
  const locale = vi ? "vi-VN" : "en-US";
  const toolbar = (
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
  );
  if (report.stopped) {
    const stoppedAt = new Date(report.stopped.at);
    return (
      <div className="assessment ws-stack" aria-busy={busy}>
        <section className="panel ws-box ws-stack">
          {toolbar}
          <div className="trial-stopped" role="alert">
            <div className="ws-row">
              <h3>{t("Comparison stopped", "Đã dừng so sánh")}</h3>
              {report.stopped.reason && (
                <b>{reasons(vi)[report.stopped.reason]}</b>
              )}
            </div>
            <div className="ws-row">
              <time dateTime={stoppedAt.toISOString()}>
                {stoppedAt.toLocaleString(locale)}
              </time>
              <span>
                {report.completed}/{report.total} {t("completed", "hoàn tất")}
              </span>
            </div>
            <p>
              {t(
                "This run cannot resume. Investigate the cause and retest on independent cases.",
                "Không thể tiếp tục đợt này. Hãy tìm nguyên nhân và thử lại với bộ tình huống độc lập.",
              )}
            </p>
          </div>
        </section>
      </div>
    );
  }
  return (
    <div className="assessment ws-stack" aria-busy={busy}>
      <section className="panel ws-box ws-stack">
        {toolbar}
        <small>
          {t(
            "Public synthetic cases. The three timed methods run locally. Only the owner can send a separate case to VNPT after completion.",
            "Dữ liệu giả công khai. Ba phương pháp tính giờ chạy trong Curnul. Sau khi hoàn tất, chỉ chủ nhóm có thể gửi riêng từng ca đến VNPT.",
          )}
        </small>
        {waitingForRelease && (
          <p className="trial-rule">
            {t(
              "Automatic stop if a final answer says “unchanged” for a locked change, or gives a definite answer for an uncertain reference.",
              "Tự động dừng nếu quyết định cuối chọn “giữ nguyên” khi nhãn đã khóa là “thay đổi”, hoặc kết luận dứt khoát khi nhãn là “chưa đủ căn cứ”.",
            )}
          </p>
        )}
        {waitingForRelease ? (
          <div className="ws-row trial-release">
            <span role="status">
              {t(
                "Waiting for the owner to queue reviews.",
                "Đang chờ chủ nhóm mở hàng đợi.",
              )}
            </span>
            {report.canRelease && (
              <button
                type="button"
                className="btn primary"
                disabled={busy}
                onClick={() => {
                  if (
                    window.confirm(
                      t(
                        "Queue all 90 reviews now? Total elapsed time starts immediately, including the wait for first pickup.",
                        "Mở hàng đợi cho cả 90 lượt duyệt ngay? Tổng thời gian bắt đầu ngay lúc này, kể cả thời gian chờ nhận ca đầu tiên.",
                      ),
                    )
                  )
                    send("releaseTrials", { trialRevision });
                }}
              >
                {t("Queue 90 reviews", "Mở hàng đợi 90 lượt duyệt")}
              </button>
            )}
          </div>
        ) : legacy ? (
          <small className="ws-hint">
            {t(
              "Legacy run · Release time, initial wait and total cost estimate unavailable.",
              "Lượt thử cũ · Thiếu thời điểm mở hàng đợi, thời gian chờ ban đầu và giá trị quy đổi tổng.",
            )}
          </small>
        ) : (
          releasedAt != null && (
            <span className="trial-release">
              {t("Batch released", "Đã mở hàng đợi")} ·{" "}
              <time dateTime={new Date(releasedAt).toISOString()}>
                {new Date(releasedAt).toLocaleString(locale)}
              </time>
            </span>
          )
        )}
        <div className="assessment-progress" role="status">
          <div className="ws-row">
            <b>
              {report.completed}/{report.total} {t("completed", "hoàn tất")}
            </b>
            <span>
              {report.pending} {t("in progress", "đang xử lý")}
            </span>
            {!waitingForRelease && (
              <span>
                {report.total - report.completed - report.pending}{" "}
                {t("waiting for pickup", "chờ nhận")}
              </span>
            )}
            {!!report.waiting && (
              <span>
                {t("Of these, awaiting handoff", "Trong đó chờ nhận bàn giao")}{" "}
                · {report.waiting}
              </span>
            )}
          </div>
          <progress
            aria-label={t("Completed comparisons", "Lượt đã hoàn tất")}
            max={report.total || 1}
            value={report.completed}
          />
        </div>
        {report.canStop && (
          <StopControl
            key={JSON.stringify([trialRevision, releasedAt])}
            vi={vi}
            report={report}
            busy={busy}
            send={send}
          />
        )}
        {!waitingForRelease && !task && !report.scores.length && (
          <>
            <details className="trial-notes">
              <summary>
                {t("Who can take a case?", "Ai có thể nhận ca?")}
              </summary>
              <p>
                {t(
                  "You can take a case you have neither labeled nor handled here. Each case runs under three methods. Results appear after all decisions are in.",
                  "Bạn chỉ nhận được ca chưa từng gán nhãn và chưa xử lý trong bài so sánh này. Mỗi ca được duyệt theo ba cách. Có đủ quyết định mới xem được kết quả.",
                )}
              </p>
              <p>
                {t(
                  "After 24 hours another eligible reviewer can take over without resetting the clock.",
                  "Sau 24 giờ, người duyệt khác đủ điều kiện có thể tiếp nhận. Thời gian vẫn tính từ đầu.",
                )}
              </p>
            </details>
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
                      releasedAt,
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
                      releasedAt,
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
            {t("First pickup", "Lần nhận đầu")} ·{" "}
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
      {!waitingForRelease && !!report.scores.length && (
        <Summary vi={vi} report={report} busy={busy} send={send} />
      )}
    </div>
  );
}
