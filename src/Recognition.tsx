import type { RecognitionRow } from "../shared/recognition.js";
import "./recognition.css";

const choices = ["confirmed", "withdrawn", "undecided"] as const;

export function Recognition({
  rows,
  vi,
}: {
  rows: RecognitionRow[];
  vi: boolean;
}) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const roles = {
    detect: t("Detected", "Phát hiện"),
    write: t("Wrote", "Viết"),
    test: t("Tested", "Kiểm thử"),
    approve: t("Approved", "Phê duyệt"),
  };
  const labels = {
    eligible: t("Eligible", "Đủ điều kiện"),
    confirmed: t("Confirmed", "Đã xác nhận"),
    withdrawn: t("Withdrawn", "Đã rút"),
    undecided: t("No decision recorded", "Chưa ghi nhận lựa chọn"),
  };
  const eligible = rows.reduce((sum, row) => sum + row.eligible, 0);
  const confirmed = rows.reduce((sum, row) => sum + row.confirmed, 0);
  const peak = Math.max(1, ...rows.map((row) => row.eligible));
  const locale = vi ? "vi-VN" : "en-US";
  const count = new Intl.NumberFormat(locale);
  const heading = t("Recognition choices", "Lựa chọn ghi công");
  return (
    <section className="panel ws-box ws-stack recognition" aria-label={heading}>
      <h2>{heading}</h2>
      <div className="rc-layout">
        <div className="rc-summary">
          <span>{t("Confirmed records", "Phiếu đã xác nhận")}</span>
          <strong>
            {count.format(confirmed)} / {count.format(eligible)}
          </strong>
          {eligible > 0 && (
            <span className="rc-rate">
              {(confirmed / eligible).toLocaleString(locale, {
                style: "percent",
                maximumFractionDigits: 1,
              })}
            </span>
          )}
        </div>
        <table aria-label={t("Recognition by role", "Ghi công theo vai trò")}>
          <thead>
            <tr>
              <th scope="col">{t("Role", "Vai trò")}</th>
              {rows.map((row) => (
                <th scope="col" key={row.role}>
                  {eligible > 0 && (
                    <span className="rc-stack" aria-hidden="true">
                      {choices.map((choice) => (
                        <span
                          key={choice}
                          data-choice={choice}
                          style={{ height: (100 * row[choice]) / peak + "%" }}
                        />
                      ))}
                    </span>
                  )}
                  {roles[row.role]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(["eligible", ...choices] as const).map((key) => (
              <tr key={key}>
                <th scope="row">
                  <span className="rc-label">
                    {key !== "eligible" && (
                      <i aria-hidden="true" data-choice={key} />
                    )}
                    {labels[key]}
                  </span>
                </th>
                {rows.map((row) => (
                  <td key={row.role}>{count.format(row[key])}</td>
                ))}
              </tr>
            ))}
            <tr>
              <th scope="row">{t("Confirmation rate", "Tỷ lệ xác nhận")}</th>
              {rows.map((row) => (
                <td key={row.role}>
                  {row.eligible ? (
                    (row.confirmed / row.eligible).toLocaleString(locale, {
                      style: "percent",
                      maximumFractionDigits: 1,
                    })
                  ) : (
                    <span
                      aria-label={t(
                        "No eligible records",
                        "Không có phiếu đủ điều kiện",
                      )}
                    >
                      —
                    </span>
                  )}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      <details>
        <summary>{t("Scope and limits", "Phạm vi và giới hạn")}</summary>
        <p>
          {t(
            "Counts verified records whose authors still have contribution access. Choices remain visible in record history.",
            "Chỉ tính phiếu đã xác minh mà tác giả vẫn có quyền đóng góp. Lựa chọn hiện trong lịch sử phiếu.",
          )}
        </p>
        <p>
          {t(
            "A missing decision does not indicate refusal. Confirmation alone cannot establish freedom from pressure or prove a credential was exported.",
            "Chưa ghi nhận lựa chọn không có nghĩa là từ chối. Xác nhận trên phiếu không chứng minh rằng quá trình diễn ra tự nguyện hoặc chứng nhận đã được xuất.",
          )}
        </p>
      </details>
    </section>
  );
}
