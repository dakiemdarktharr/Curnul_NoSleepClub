import { useState } from "react";
import { Download } from "lucide-react";
import type { Credential, WorkRole } from "../shared/work";
import type { Receipt } from "../shared/receipt";
import "./savedProfile.css";

const roles = ["detect", "write", "test", "approve"] as const;
const colors = ["#ff824d", "#c0afff", "#d8efa0", "#ffdbb7"];

export function SavedProfile({
  vi,
  rows,
  singles,
}: {
  vi: boolean;
  rows: Credential[];
  singles?: Receipt[];
}) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const labels: Record<WorkRole, string> = {
    detect: t("Detection", "Phát hiện"),
    write: t("Writing", "Viết"),
    test: t("Testing", "Kiểm thử"),
    approve: t("Approval", "Phê duyệt"),
  };
  const [filter, setFilter] = useState<WorkRole | null>(null);
  // Different contributions can project to identical public fields. Never
  // count file rows as distinct work or attach unverified event dates.
  const groups = new Map<
    string,
    { row: Credential; index: number; count: number }
  >();
  rows.forEach((row, index) => {
    const key = row.role + "/" + row.version;
    const entry = groups.get(key);
    if (entry) entry.count++;
    else groups.set(key, { row, index, count: 1 });
  });
  const counts = roles.map(
    (role) => rows.filter((row) => row.role === role).length,
  );
  const visible = Array.from(groups.values()).filter(
    ({ row }) => !filter || row.role === filter,
  );
  return (
    <section className="saved-profile">
      <div className="saved-title">
        <h2>{rows[0].name}</h2>
        <span>
          {rows.length} {t("file entries", "mục trong tệp")}
        </span>
      </div>
      <div className="saved-strip" aria-hidden="true">
        {counts.map((count, i) => (
          <span
            key={roles[i]}
            style={{
              flex: count,
              background: colors[i],
              opacity: !filter || filter === roles[i] ? 1 : 0.26,
            }}
          />
        ))}
      </div>
      <div
        className="saved-filters"
        role="group"
        aria-label={t("Filter by role", "Lọc theo vai trò")}
      >
        {roles.map((role, i) => (
          <button
            type="button"
            key={role}
            aria-pressed={filter === role}
            disabled={!counts[i]}
            onClick={() => setFilter(filter === role ? null : role)}
            style={{ background: colors[i] }}
          >
            <span>{labels[role]}</span>
            <b>{counts[i]}</b>
          </button>
        ))}
      </div>
      <div className="saved-title">
        <b>{t("Role and version", "Vai trò và phiên bản")}</b>
        {filter && (
          <button type="button" onClick={() => setFilter(null)}>
            {t("Show all", "Xem tất cả")}
          </button>
        )}
      </div>
      <ul>
        {visible.map(({ row, index, count }) => (
          <li key={index}>
            <span>
              {labels[row.role]} · v{row.version}
            </span>
            {count > 1 && <span>× {count}</span>}
            {singles && (
              <a
                className="saved-single"
                download="Curnul-credential.json"
                aria-label={
                  t("Save one signed entry", "Tải một mục đã ký") +
                  " · " +
                  labels[row.role] +
                  " v" +
                  row.version
                }
                href={
                  "data:application/json;charset=utf-8," +
                  encodeURIComponent(JSON.stringify(singles[index], null, 2))
                }
              >
                <Download size={15} aria-hidden="true" />
                {t("Save one", "Tải riêng")}
              </a>
            )}
          </li>
        ))}
      </ul>
      {groups.size < rows.length && (
        <small>
          {t(
            "Identical entries are grouped. The file cannot distinguish separate outcomes.",
            "Các mục giống nhau được gộp. Tệp không phân biệt được các kết quả công việc riêng biệt.",
          )}
        </small>
      )}
    </section>
  );
}
