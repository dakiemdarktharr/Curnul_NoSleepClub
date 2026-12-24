import { useState } from "react";
import type { FeedRow, ImportStats } from "../shared/import";

export const outcomeNames = {
  added: ["Added", "Thêm mới"],
  updated: ["Updated", "Cập nhật"],
  unchanged: ["Unchanged", "Giữ nguyên"],
  older: ["Older ignored", "Bỏ qua bản cũ"],
} satisfies Record<keyof ImportStats, string[]>;

export function FeedVersions({ rows, vi }: { rows: FeedRow[]; vi: boolean }) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const [query, search] = useState("");
  const [filter, setFilter] = useState("");
  const [source, setSource] = useState("");
  const needle = query.trim().toUpperCase();
  const selected = rows.filter(
    (row) =>
      (!source || row.source === source) &&
      row.id.includes(needle) &&
      (!filter ||
        (filter === "withdrawn"
          ? row.storedWithdrawn
          : row.outcome === filter)),
  );
  const title = t("Versions at import", "Phiên bản lúc nhập");
  const withdrawn = t("Withdrawn", "Đã rút");
  const version = (n: number, retired: boolean) => (
    <td>
      v{n}
      {retired && <span>{withdrawn}</span>}
    </td>
  );
  return (
    <details className="fr-versions">
      <summary>
        {title} · {rows.length}
      </summary>
      <div className="fr-tools">
        <input
          type="search"
          value={query}
          aria-label={t("Find ID", "Tìm mã")}
          placeholder={t("Find ID", "Tìm mã")}
          onChange={(e) => search(e.target.value)}
        />
        <select
          aria-label={t("Import source", "Nguồn nhập")}
          value={source}
          onChange={(e) => setSource(e.target.value)}
        >
          <option value="">{t("Both sources", "Cả hai nguồn")}</option>
          <option value="ticket">Ticket</option>
          <option value="sop">SOP</option>
        </select>
        <select
          aria-label={t("Import outcome", "Kết quả từng mã")}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="">{t("All results", "Mọi kết quả")}</option>
          {Object.entries(outcomeNames).map(([key, label]) => (
            <option key={key} value={key}>
              {label[+vi]}
            </option>
          ))}
          <option value="withdrawn">
            {t("Stored as withdrawn", "Đã rút khi lưu")}
          </option>
        </select>
      </div>
      <div className="fr-match">
        <output>
          {selected.length} / {rows.length}
        </output>
        {(source || query || filter) && (
          <button
            type="button"
            onClick={() => {
              search("");
              setFilter("");
              setSource("");
            }}
          >
            {t("Clear filters", "Xóa bộ lọc")}
          </button>
        )}
      </div>
      {selected.length ? (
        <div
          className="fr-viewport"
          tabIndex={0}
          role="region"
          aria-label={title}
        >
          <table aria-label={title}>
            <thead>
              <tr>
                <th scope="col">{t("Record", "Mã")}</th>
                <th scope="col">{t("Received", "Nhận")}</th>
                <th scope="col">{t("Stored", "Đã lưu")}</th>
              </tr>
            </thead>
            <tbody>
              {selected.map((row) => (
                <tr key={row.id}>
                  <th scope="row">
                    <code>{row.id}</code>
                    <div>
                      <i data-stat={row.outcome} />
                      {outcomeNames[row.outcome][+vi]}
                    </div>
                  </th>
                  {version(row.version, row.withdrawn)}
                  {version(row.storedVersion, row.storedWithdrawn)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        t("No matching records", "Không có mã phù hợp")
      )}
    </details>
  );
}
