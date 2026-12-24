import { useState } from "react";
import type { ReviewReport, Timing } from "../shared/reviewReport";
import type { WorkspaceData } from "../shared/session";
import { appealCoverage } from "./appealCoverage";
import "./reviewOutcomes.css";

function duration(ms: number | null, vi: boolean) {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return "—";
  const minutes = Math.floor(ms / 60000);
  const hours = Math.floor(minutes / 60);
  if (hours >= 24)
    return (
      Math.floor(hours / 24) +
      (vi ? " ngày" : "d") +
      (hours % 24 ? " " + (hours % 24) + (vi ? " giờ" : "h") : "")
    );
  if (hours)
    return (
      hours +
      (vi ? " giờ" : "h") +
      (minutes % 60 ? " " + (minutes % 60) + (vi ? " phút" : "m") : "")
    );
  if (minutes) return minutes + (vi ? " phút" : "m");
  return (
    (ms > 0 && ms < 1000 ? "<1" : Math.floor(ms / 1000)) + (vi ? " giây" : "s")
  );
}

export default function ReviewOutcomes({
  vi,
  data,
  report,
  now,
  onOpen,
}: {
  vi: boolean;
  data: WorkspaceData;
  report: ReviewReport;
  now: number;
  onOpen: (id: string) => void;
}) {
  const [kind, setKind] = useState<"appeals" | "corrections">("appeals");
  if (data.actor.role !== "owner") return null;
  const t = (en: string, vn: string) => (vi ? vn : en);
  const roles = {
    detect: t("Detected", "Phát hiện"),
    write: t("Wrote", "Viết"),
    test: t("Tested", "Kiểm thử"),
    approve: t("Approved", "Phê duyệt"),
  };
  const categories = {
    blocked: t("Blocked", "Thiếu người duyệt"),
    author: t("Author unavailable", "Tác giả mất quyền"),
    owner: t("Owner only", "Chỉ chủ nhóm"),
    available: t("Ready to assign", "Có thể phân công"),
    assigned: t("Assigned", "Đã phân công"),
  };
  const next = {
    blocked: t(
      "Check replacement reviewer permissions",
      "Kiểm tra quyền của người duyệt thay thế",
    ),
    author: t("Check author access", "Kiểm tra quyền của tác giả"),
    owner: t("Review as owner", "Chủ nhóm có thể duyệt"),
    available: t("Assign a new reviewer", "Phân công người duyệt mới"),
    assigned: t("Reviewer assigned", "Đã phân công người duyệt"),
  };
  const items = new Map(data.items.map((item) => [item.id, item]));
  // The server orders the queue oldest first, with unknown start times last.
  const queue = report.waiting.flatMap(({ id, since }) => {
    const item = items.get(id);
    if (!item?.appeal || item.state !== "pending") return [];
    const coverage = appealCoverage(data, item, now);
    return [
      {
        item,
        coverage,
        wait: duration(since ? now - Date.parse(since) : null, vi),
      },
    ];
  });
  const metrics: [keyof Timing, string][] = [
    ["opened", t("Opened", "Đã mở")],
    ["pending", t("Pending", "Đang chờ")],
    ["interrupted", t("Interrupted", "Gián đoạn")],
    ["completed", t("Completed", "Hoàn tất")],
    ["measured", t("Measured", "Đã đo")],
    ["medianMs", t("Median", "Trung vị")],
    ["p90Ms", "P90"],
  ];
  const tabs = {
    appeals: t("Appeal episodes", "Lượt xem xét lại"),
    corrections: t("Correction episodes", "Lượt sửa phiếu"),
  };
  return (
    <div className="ws-stack review-outcomes">
      <section className="panel ws-box ws-stack">
        <div className="ws-row">
          <h2>{t("Pending appeals", "Yêu cầu xem xét lại đang chờ")}</h2>
          <strong className="ro-count">{queue.length}</strong>
        </div>
        {queue.length === 0 ? (
          <p>{t("No appeals waiting.", "Không có yêu cầu nào đang chờ.")}</p>
        ) : (
          <>
            <dl className="ro-totals">
              {Object.entries(categories).map(([key, label]) => (
                <div key={key} data-coverage={key}>
                  <dt>{label}</dt>
                  <dd>{queue.filter((row) => row.coverage === key).length}</dd>
                </div>
              ))}
            </dl>
            <ol className="ro-queue">
              {queue.map(({ item, coverage, wait }) => (
                <li key={item.id} data-coverage={coverage}>
                  <div>
                    <strong>{item.title}</strong>
                    <span>{next[coverage]}</span>
                  </div>
                  <span>
                    {wait === "—"
                      ? t("Wait unknown", "Chưa rõ thời gian chờ")
                      : t("Waiting ", "Đã chờ ") + wait}
                  </span>
                  <button
                    type="button"
                    className="ws-choice"
                    aria-label={t("Open ", "Mở ") + item.title}
                    onClick={() => onOpen(item.id)}
                  >
                    {t("Open", "Mở")} <span aria-hidden="true">→</span>
                  </button>
                </li>
              ))}
            </ol>
          </>
        )}
      </section>
      <section className="panel ws-box ws-stack">
        <div className="ws-row">
          <h2>{t("By contribution role", "Theo vai trò đóng góp")}</h2>
          <div
            className="ro-tabs"
            role="group"
            aria-label={t("Episode type", "Loại lượt xử lý")}
          >
            {(["appeals", "corrections"] as const).map((key) => (
              <button
                type="button"
                key={key}
                className="ws-choice"
                aria-pressed={kind === key}
                onClick={() => setKind(key)}
              >
                {tabs[key]}
              </button>
            ))}
          </div>
        </div>
        <table aria-label={tabs[kind]}>
          <thead>
            <tr>
              <th scope="col">{t("All time", "Toàn kỳ")}</th>
              {report.byRole.map(({ role }) => (
                <th key={role} scope="col">
                  {roles[role]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {metrics.map(([key, label]) => (
              <tr key={key}>
                <th scope="row">{label}</th>
                {report.byRole.map((row) => (
                  <td key={row.role}>
                    {key === "medianMs" || key === "p90Ms"
                      ? duration(row[kind][key], vi)
                      : row[kind][key]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <details>
          <summary>{t("How this is measured", "Cách tính số liệu")}</summary>
          <p>
            {t(
              "Each episode uses the role recorded on its opening version. Episodes excluded from both tabs for missing roles",
              "Mỗi lượt tính theo vai trò của phiên bản khi mở lượt. Tổng số lượt thiếu vai trò bị loại khỏi hai bảng",
            )}{" "}
            · {report.unknownRole}
          </p>
          <p>
            {t(
              "An appeal ends at the next decision on that version, including a request for changes. A correction runs from a change request to the next revision on a manually created record. Linked records count only for appeals.",
              "Lượt xem xét lại kết thúc khi có quyết định trên cùng phiên bản, kể cả yêu cầu sửa. Lượt sửa tính từ lúc được yêu cầu sửa đến lần cập nhật phiên bản kế tiếp của phiếu tạo thủ công. Phiếu liên kết chỉ tính lượt xem xét lại.",
            )}
          </p>
          <p>
            {t(
              "Superseded or expired episodes count as interrupted. Median and P90 use completed episodes with valid timestamps, including waiting time. P90 uses the nearest rank. A dash means no timing data.",
              "Lượt bị thay thế hoặc hết hiệu lực tính là gián đoạn. Trung vị và P90 tính cả thời gian chờ của các lượt hoàn tất có mốc giờ hợp lệ. P90 lấy thứ hạng làm tròn lên. Dấu gạch ngang chỉ thời gian chưa xác định.",
            )}
          </p>
          <p>
            {t(
              "The queue shows current appeals and reviewer permissions at the last refresh. Availability depends on the reviewer’s schedule.",
              "Danh sách chờ phản ánh yêu cầu và quyền duyệt tại lần tải gần nhất. Cần kiểm tra thêm lịch của người duyệt.",
            )}
          </p>
        </details>
      </section>
    </div>
  );
}
