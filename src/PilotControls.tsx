import type { WorkspaceData } from "../shared/session";

export default function PilotControls({
  vi,
  pilot,
  send,
}: {
  vi: boolean;
  pilot: WorkspaceData["pilot"];
  send: (action: string, fields: Record<string, unknown>) => void;
}) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const { locked, revision } = pilot;
  const button = locked
    ? t("Unlock sharing and downloads", "Mở khóa chia sẻ và tải xuống")
    : t("Lock sharing and downloads", "Khóa chia sẻ và tải xuống");
  const changes = locked
    ? t(
        "Unlocking restores no permissions. A reviewer must grant export again before a contributor can download or choose to share a credential again.",
        "Mở khóa không khôi phục quyền cũ. Người duyệt cần cấp lại quyền xuất để tác giả có thể tải chứng nhận hoặc chủ động chia sẻ lại.",
      )
    : t(
        "Locking permanently clears all export grants and stops all credential sharing across this workspace and its projects. You can unlock later. Each credential will need a new grant and a new sharing decision.",
        "Khóa sẽ thu hồi vĩnh viễn các quyền xuất hiện có và ngừng chia sẻ mọi chứng nhận trong không gian này, kể cả các dự án. Bạn có thể mở khóa sau. Mỗi chứng nhận cần được cấp quyền mới và tác giả phải chủ động chia sẻ lại.",
      );
  const retained = t(
    "Internal reviews and credit confirmations remain intact. Previously downloaded files are unaffected.",
    "Kết quả duyệt nội bộ và xác nhận ghi công được giữ nguyên. Tệp đã tải trước đó không bị ảnh hưởng.",
  );
  return (
    <section className="panel ws-box ws-stack">
      <h2>{t("Pilot controls", "Kiểm soát thử nghiệm")}</h2>
      <p>{changes}</p>
      <small>{retained}</small>
      <div className="ws-row">
        <button
          className={locked ? "btn" : "btn ws-danger"}
          type="button"
          onClick={() => {
            if (window.confirm([button + "?", changes, retained].join("\n\n")))
              send("setPilot", { locked: !locked, revision });
          }}
        >
          {button}
        </button>
      </div>
    </section>
  );
}
