import type { WorkspaceData } from "../shared/session";
import "./storageUsage.css";

type Usage = NonNullable<WorkspaceData["storage"]>;
export function StorageUsage({
  usage,
  vi,
  compact = false,
}: {
  usage: Usage;
  vi: boolean;
  compact?: boolean;
}) {
  const { bytes, ordinaryLimit, sessionLimit, limit } = usage;
  const t = (en: string, vn: string) => (vi ? vn : en);
  const fmt = new Intl.NumberFormat(vi ? "vi-VN" : "en-US", {
    maximumFractionDigits: 1,
  });
  const kib = (n: number) => fmt.format(n / 1024) + " KiB";
  const free = Math.max(0, ordinaryLimit - bytes);
  const alert =
    bytes >= sessionLimit
      ? t(
          "Session budget exhausted. Keep your current session and contact the operator now.",
          "Đã chạm ngưỡng đăng nhập. Giữ phiên hiện tại và liên hệ người vận hành ngay.",
        )
      : bytes >= ordinaryLimit
        ? t(
            "Normal storage full. Pause imports and check the recovery copy.",
            "Đã đầy vùng ghi thường. Dừng nhập dữ liệu và kiểm tra bản khôi phục.",
          )
        : bytes >= limit * 0.75
          ? t(
              "Storage is at least 75% full. Test a restore before importing more.",
              "Đã dùng ít nhất 75% kho. Thử khôi phục trước khi nhập thêm.",
            )
          : null;
  if (compact)
    return alert ? (
      <p className="ws-error" role="status">
        {alert}
      </p>
    ) : null;
  const parts = [
    [ordinaryLimit, t("Normal writes", "Ghi thường")],
    [sessionLimit, t("Sign-in buffer", "Dự phòng đăng nhập")],
    [limit, t("Safety buffer", "Dự phòng thu hồi")],
  ] as const;
  return (
    <section className="panel ws-box ws-stack storage-usage">
      <h2>{t("Workspace storage", "Dung lượng nhóm")}</h2>
      <div className="su-numbers">
        <div>
          {t("Allocated", "Đã cấp phát")}
          <strong>{kib(bytes)}</strong>
        </div>
        <div>
          {t("Normal growth left", "Còn cho ghi thường")}
          <strong>{kib(free)}</strong>
        </div>
      </div>
      <div className="su-strip" aria-hidden="true">
        {parts.map(([end, label], index) => {
          const start = index === 0 ? 0 : parts[index - 1][0];
          return (
            <span key={label} style={{ flex: end - start }}>
              <i
                style={{
                  width:
                    Math.max(
                      0,
                      Math.min(100, ((bytes - start) * 100) / (end - start)),
                    ) + "%",
                }}
              />
            </span>
          );
        })}
      </div>
      <dl>
        {parts.map(([end, label], i) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{kib(end - (i === 0 ? 0 : parts[i - 1][0]))}</dd>
          </div>
        ))}
      </dl>
      <details>
        <summary>{t("How to read this", "Cách đọc dung lượng")}</summary>
        <p>
          {t(
            "SQLite file size includes reusable pages. Sign-ins cannot grow the file into the last buffer. Revocations may use both buffers and can still fail at 4 MiB. Only a restore test confirms recoverability.",
            "Tệp SQLite gồm cả trang tái sử dụng. Đăng nhập không thể làm tệp tăng vào vùng cuối. Thu hồi có thể dùng cả hai vùng dự phòng và vẫn có thể thất bại ở 4 MiB. Cần thử khôi phục để xác nhận bản sao dùng được.",
          )}
        </p>
      </details>
    </section>
  );
}
