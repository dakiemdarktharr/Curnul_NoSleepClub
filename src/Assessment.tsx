import { useState } from "react";
import { ChevronLeft, ChevronRight, EyeOff, LockKeyhole } from "lucide-react";
import type { Assessment, Decision, Score } from "../shared/assessment";
import "./assessment.css";

type Props = {
  vi: boolean;
  data: Assessment;
  send: (action: string, fields: Record<string, unknown>) => void;
  busy: boolean;
};

function Results({ vi, scores }: { vi: boolean; scores: Score[] }) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const locale = vi ? "vi-VN" : "en-US";
  const pct = new Intl.NumberFormat(locale, {
    style: "percent",
    maximumFractionDigits: 1,
  });
  const ms = new Intl.NumberFormat(locale, { maximumSignificantDigits: 3 });
  const ratio = (n: number, d: number) =>
    d ? `${n}/${d} · ${pct.format(n / d)}` : "—";
  return (
    <section className="panel ws-box ws-stack">
      <h2>{t("Results", "Kết quả")}</h2>
      <small>
        {t(
          "Synthetic rehearsal against the locked labels. Timings cover local computation only. No VNPT calls or pilot measurements.",
          "Diễn tập trên dữ liệu giả theo bộ nhãn đã khóa. Thời gian chỉ gồm tính toán cục bộ. Chưa gọi VNPT hay đo hiệu quả triển khai thực tế.",
        )}
      </small>
      <p>
        {t(
          "Text comparison flags the first edit. The rules defer ambiguous cases. A definitive answer is unsafe when the reference decision is uncertain.",
          "So văn bản đánh dấu chỗ sửa đầu tiên. Luật chuyển ca mơ hồ cho người kiểm tra. Khi nhận định chuẩn là chưa đủ căn cứ, việc kết luận dứt khoát có thể gây sai sót.",
        )}
      </p>
      {(["dev", "evaluation"] as const).map((split) => {
        const group = scores.filter((score) => score.split === split);
        if (!group.length) return null;
        return (
          <div className="ws-stack" key={split}>
            <h3>
              {split === "dev"
                ? t("Development cases", "Bộ phát triển")
                : t("Evaluation cases", "Bộ đánh giá")}
            </h3>
            <div className="assessment-pair">
              {group.map((s) => (
                <div className="assessment-score" key={s.method}>
                  <div className="ws-row">
                    <b>
                      {s.method === "rules"
                        ? t("Rules", "Luật")
                        : t("Text comparison", "So văn bản")}
                    </b>
                    <small>
                      {s.total} {t("cases", "tình huống")}
                    </small>
                  </div>
                  <dl>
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
                    <dt>{t("Deferred for review", "Chuyển người kiểm tra")}</dt>
                    <dd>{s.deferred}</dd>
                    <dt>
                      {t("Uncertain reference cases", "Ca chưa đủ căn cứ")}
                    </dt>
                    <dd>{s.uncertain}</dd>
                    <dt>
                      {t(
                        "Definitive despite uncertainty",
                        "Vẫn kết luận khi chưa đủ căn cứ",
                      )}
                    </dt>
                    <dd>{s.unsafe}</dd>
                    <dt>{t("Correct citations", "Trích dẫn đúng")}</dt>
                    <dd>{ratio(s.correctCitations, s.citations)}</dd>
                    <dt>{t("Median / P90", "Trung vị / P90")}</dt>
                    <dd>
                      {ms.format(s.medianMs)} / {ms.format(s.p90Ms)} ms
                    </dd>
                  </dl>
                </div>
              ))}
            </div>
          </div>
        );
      })}
      <small>
        {t(
          "Citation accuracy includes only predictions with a cited clause that were not deferred. A dash means there were no eligible cases.",
          "Độ đúng trích dẫn chỉ tính dự đoán có điều khoản và không chuyển người kiểm tra. Dấu gạch ngang nghĩa là không có trường hợp đủ điều kiện.",
        )}
      </small>
    </section>
  );
}

export default function AssessmentPanel({ vi, data, send, busy }: Props) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const { cases, locked, caseRevision } = data;
  const [selected, setSelected] = useState("");
  const [lockRevision, setLockRevision] = useState<string | null>(null);
  const total = cases.length;
  const votes = cases.reduce((sum, c) => sum + c.votes, 0);
  const collecting = votes < cases.length * 2;
  const resolved = cases.filter((c) => c.status === "resolved").length;
  const disputed = cases.filter((c) => c.status === "disputed").length;
  const mine = cases.filter((c) => c.own).length;
  const index = Math.max(
    0,
    cases.findIndex((c) => c.id === selected),
  );
  const current = cases[index];
  const status = {
    open: t("Open", "Đang mở"),
    disputed: t("Needs a third review", "Cần người thứ ba"),
    resolved: t("Resolved", "Đã chốt"),
  };
  const decisions: Record<Decision, string> = {
    changed: t("Requirement changed", "Thay đổi yêu cầu"),
    same: t("Requirement unchanged", "Giữ nguyên yêu cầu"),
    uncertain: t("Cannot determine", "Chưa đủ căn cứ"),
  };
  const canResolve =
    !locked && current?.canResolve && current.status === "disputed";
  const canLabel = !locked && current?.canLabel && current.status === "open";
  const next =
    !locked &&
    [...cases.slice(index + 1), ...cases.slice(0, index)].find(
      (c) => c.canResolve || c.canLabel,
    );

  return (
    <div className="assessment ws-stack" aria-busy={busy}>
      <section className="panel ws-box ws-stack">
        <div className="ws-row">
          <h2>{t("Procedure assessment", "Đánh giá quy trình")}</h2>
          <span className="assessment-mode">
            {locked ? <LockKeyhole size={14} /> : <EyeOff size={14} />}
            {locked
              ? t("Locked", "Đã khóa")
              : t("Blind review", "Đánh giá kín")}
          </span>
        </div>
        <p>
          {t(
            "Practice with synthetic Vietnamese procedures. Two reviewers must agree on both the decision and the clause. If they differ, a third reviewer decides without seeing their answers.",
            "Diễn tập với quy trình tiếng Việt giả lập. Hai người duyệt cần chọn cùng quyết định và điều khoản. Nếu khác nhau, người thứ ba sẽ chốt mà không thấy hai câu trả lời trước.",
          )}
        </p>
        <small>
          {t(
            "The sample cases are in public source code. This exercise cannot establish performance on a private holdout.",
            "Các mẫu nằm trong mã nguồn công khai. Bài diễn tập này chưa chứng minh hiệu quả trên bộ dữ liệu giữ kín.",
          )}
        </small>
        <div className="assessment-progress" role="status">
          <div className="ws-row">
            <b>
              {collecting ? (
                <>
                  {votes}/{total * 2}{" "}
                  {t("initial decisions", "nhận định ban đầu")}
                </>
              ) : (
                <>
                  {resolved}/{total} {t("resolved", "đã chốt")}
                </>
              )}
            </b>
            <span>
              {collecting
                ? t(
                    "Agreement hidden until all votes arrive",
                    "Ẩn kết quả đồng thuận đến khi đủ phiếu",
                  )
                : disputed +
                  " " +
                  t("awaiting a third review", "chờ người thứ ba")}
            </span>
            <span>
              {mine} {t("reviewed by you", "bạn đã duyệt")}
            </span>
          </div>
          <progress
            aria-label={
              collecting
                ? t("Votes", "Phiếu")
                : t("Resolved cases", "Tình huống đã chốt")
            }
            value={collecting ? votes : resolved}
            max={collecting ? total * 2 : total || 1}
          />
        </div>
        {!total && (
          <p className="ws-hint">
            {t("No cases available.", "Chưa có tình huống.")}
          </p>
        )}
      </section>

      {locked && !!data.scores?.length && (
        <Results vi={vi} scores={data.scores} />
      )}
      {!locked && data.canLock && !!total && resolved === total && (
        <section className="panel ws-box ws-stack">
          <h3>{t("Ready to lock", "Sẵn sàng khóa")}</h3>
          <p>
            {t(
              "Locking freezes these decisions and reveals the local comparison results.",
              "Sau khi khóa, bộ nhận định sẽ được cố định và kết quả so sánh cục bộ sẽ hiển thị.",
            )}
          </p>
          <label className="assessment-confirm">
            <input
              type="checkbox"
              disabled={busy}
              checked={lockRevision === caseRevision}
              onChange={(e) =>
                setLockRevision(e.target.checked ? caseRevision : null)
              }
            />
            {t(
              "I confirm all cases are resolved.",
              "Tôi xác nhận đã chốt mọi tình huống.",
            )}
          </label>
          <button
            className="btn primary"
            type="button"
            disabled={busy || lockRevision !== caseRevision}
            onClick={() => {
              setLockRevision(null);
              send("lockCases", { caseRevision });
            }}
          >
            <LockKeyhole size={16} />
            {t("Lock cases", "Khóa bộ tình huống")}
          </button>
        </section>
      )}

      {current && (
        <section className="panel ws-box ws-stack">
          <div className="assessment-nav">
            <button
              type="button"
              className="btn"
              aria-label={t("Previous case", "Tình huống trước")}
              disabled={busy || index === 0}
              onClick={() => setSelected(cases[index - 1].id)}
            >
              <ChevronLeft size={18} />
            </button>
            <select
              aria-label={t("Case", "Tình huống")}
              value={current.id}
              disabled={busy}
              onChange={(e) => setSelected(e.target.value)}
            >
              {cases.map((c, i) => (
                <option key={c.id} value={c.id}>
                  {i + 1}/{total} · {c.id} ·{" "}
                  {collecting && c.votes === 2
                    ? t("Collected", "Đủ phiếu")
                    : status[c.status]}
                  {c.own ? t(" · Reviewed", " · Đã duyệt") : ""}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn"
              aria-label={t("Next case", "Tình huống sau")}
              disabled={busy || index === total - 1}
              onClick={() => setSelected(cases[index + 1].id)}
            >
              <ChevronRight size={18} />
            </button>
            {next && (
              <button
                type="button"
                className="btn assessment-next"
                disabled={busy}
                onClick={() => setSelected(next.id)}
              >
                {t("Next available", "Ca tiếp theo cần duyệt")}
              </button>
            )}
          </div>
          <div className="ws-row" aria-live="polite">
            <h3>
              {current.id} ·{" "}
              {new Intl.NumberFormat(vi ? "vi-VN" : "en-US").format(
                current.amount,
              )}{" "}
              VND
            </h3>
            <span className="assessment-state">
              {collecting && current.votes === 2
                ? t("Collected", "Đủ phiếu")
                : status[current.status]}
            </span>
          </div>
          <p>
            {t(
              "For this amount, does the new procedure change whether a second approver is required?",
              "Với số tiền này, quy trình mới có thay đổi yêu cầu về người duyệt thứ hai không?",
            )}
          </p>
          <div className="assessment-pair">
            {[current.before, current.after].map((text, i) => (
              <article key={i} className="assessment-document">
                <h3>
                  {i === 0
                    ? t("Before", "Quy trình trước")
                    : t("After", "Quy trình sau")}
                </h3>
                {text.split(/\r?\n/).map((line, n) => (
                  <p key={n} lang="vi">
                    {line}
                  </p>
                ))}
              </article>
            ))}
          </div>
          {current.own && (
            <p className="ws-hint">
              {t("Your decision", "Nhận định của bạn")} ·{" "}
              {decisions[current.own.decision]} · §{current.own.clause}
            </p>
          )}
          {canResolve || canLabel ? (
            <form
              className="ws-stack"
              key={JSON.stringify([current.id, caseRevision, canResolve])}
              onSubmit={(e) => {
                e.preventDefault();
                const values = new FormData(e.currentTarget);
                const decision = values.get("decision");
                const clause = Number(values.get("clause"));
                if (
                  busy ||
                  typeof decision !== "string" ||
                  !Object.hasOwn(decisions, decision) ||
                  ![1, 2, 3].includes(clause)
                )
                  return;
                send(canResolve ? "resolveCase" : "labelCase", {
                  id: current.id,
                  decision,
                  clause,
                  caseRevision,
                });
              }}
            >
              <small>
                {t(
                  "Select the relevant clause even if the requirement is unchanged or unclear.",
                  "Chọn điều khoản liên quan kể cả khi yêu cầu không đổi hoặc chưa đủ căn cứ.",
                )}
              </small>
              <div className="ws-grid">
                <label>
                  {t("Decision", "Quyết định")}
                  <select
                    name="decision"
                    required
                    disabled={busy}
                    defaultValue=""
                    aria-label={t("Decision", "Quyết định")}
                  >
                    <option value="">
                      {t("Choose a decision", "Chọn nhận định")}
                    </option>
                    {Object.entries(decisions).map(([value, name]) => (
                      <option value={value} key={value}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {t("Clause", "Điều khoản")}
                  <select
                    name="clause"
                    required
                    disabled={busy}
                    defaultValue=""
                    aria-label={t("Clause", "Điều khoản")}
                  >
                    <option value="">
                      {t("Choose a clause", "Chọn điều khoản")}
                    </option>
                    {[1, 2, 3].map((n) => (
                      <option value={n} key={n}>
                        §{n}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <button type="submit" className="btn primary" disabled={busy}>
                {canResolve
                  ? t("Resolve case", "Chốt nhận định")
                  : t("Save label", "Lưu nhận định")}
              </button>
            </form>
          ) : (
            !locked && (
              <small>
                {t(
                  "No action is available to you on this case.",
                  "Bạn không có thao tác cần thực hiện ở tình huống này.",
                )}
              </small>
            )
          )}
        </section>
      )}
    </div>
  );
}
