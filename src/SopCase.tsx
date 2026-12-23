import type { Case, Decision } from "../shared/assessment";

export function decisionsFor(vi: boolean) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const decisions: Record<Decision, string> = {
    changed: t("Requirement changed", "Thay đổi yêu cầu"),
    same: t("Requirement unchanged", "Giữ nguyên yêu cầu"),
    uncertain: t("Cannot determine", "Chưa đủ căn cứ"),
  };
  return decisions;
}

export function SopCase({
  vi,
  current,
}: {
  vi: boolean;
  current: Pick<Case, "before" | "after">;
}) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  return (
    <>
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
    </>
  );
}

export function DecisionFields({ vi, busy }: { vi: boolean; busy: boolean }) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const decisions = decisionsFor(vi);
  return (
    <>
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
            <option value="">{t("Choose a decision", "Chọn nhận định")}</option>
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
            <option value="">{t("Choose a clause", "Chọn điều khoản")}</option>
            {[1, 2, 3].map((n) => (
              <option value={n} key={n}>
                §{n}
              </option>
            ))}
          </select>
        </label>
      </div>
    </>
  );
}
