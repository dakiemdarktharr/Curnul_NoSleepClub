import type { WorkspaceData } from "../shared/session";
import { useSopExpiry } from "./SopImpact";
import { money } from "./ReviewLimits";

export function CosignTasks({
  task,
  clockOffset,
  vi,
  busy,
  send,
}: {
  task: NonNullable<WorkspaceData["cosignTasks"]>[number];
  clockOffset: number;
  vi: boolean;
  busy: boolean;
  send: (action: string, fields: Record<string, unknown>) => Promise<boolean>;
}) {
  const started = useSopExpiry(task.start, clockOffset);
  const expired = useSopExpiry(
    Math.min(task.validUntil ?? Infinity, task.start + 1800000),
    clockOffset,
  );
  const t = (en: string, vn: string) => (vi ? vn : en);
  if (expired) return null;
  return (
    <section className="panel ws-box ws-stack ws-cosign">
      <div className="ws-row">
        <strong>
          {t("Second review", "Duyệt lần hai")} · v{task.version}
        </strong>
        <time dateTime={new Date(task.start).toISOString()}>
          {new Date(task.start).toLocaleString(vi ? "vi-VN" : "en-GB", {
            timeZone: "Asia/Ho_Chi_Minh",
          })}{" "}
          UTC+7
        </time>
      </div>
      <h3>{task.title}</h3>
      <div>
        {money(task.amount, vi)} · {task.role}
      </div>
      <details>
        <summary>{t("Review evidence", "Xem bằng chứng")}</summary>
        <p>{task.source}</p>
        <p>{task.evidence}</p>
        {!task.cosigned && (
          <button
            type="button"
            className="btn primary"
            disabled={busy}
            onClick={() => {
              if (
                window.confirm(
                  t(
                    "Confirm this evidence for the primary reviewer?",
                    "Xác nhận bằng chứng này cho người duyệt chính?",
                  ),
                )
              )
                void send("cosign", { id: task.id, booking: task.booking });
            }}
          >
            {t("Confirm second review", "Xác nhận lượt duyệt thứ hai")}
          </button>
        )}
      </details>
      {!started && !task.cosigned && (
        <button
          type="button"
          className="btn ws-decline-pair"
          disabled={busy}
          onClick={() => {
            if (
              window.confirm(
                t(
                  "Decline this time and release both seats? The ticket stays pending and still needs two reviewers.",
                  "Từ chối khung giờ này và hủy lịch của cả hai người? Phiếu vẫn chờ duyệt và vẫn cần hai người.",
                ),
              )
            )
              void send("declinePair", { id: task.id, booking: task.booking });
          }}
        >
          {t("Decline time slot", "Từ chối giờ hẹn")}
        </button>
      )}
      {task.cosigned && (
        <strong role="status">
          {t("Second review confirmed", "Đã có xác nhận thứ hai")}
        </strong>
      )}
    </section>
  );
}
