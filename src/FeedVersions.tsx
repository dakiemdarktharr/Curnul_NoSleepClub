import type { WorkspaceData } from "../shared/session";
import { useState } from "react";
import type { FeedRow, ImportStats } from "../shared/import";

export const outcomeNames = {
  added: ["Added", "Thêm mới"],
  updated: ["Updated", "Cập nhật"],
  unchanged: ["Unchanged", "Giữ nguyên"],
  older: ["Older ignored", "Bỏ qua bản cũ"],
} satisfies Record<keyof ImportStats, string[]>;

export function FeedVersions({
  rows,
  vi,
  comparison,
}: {
  rows: FeedRow[];
  vi: boolean;
  comparison?: WorkspaceData["feedComparison"];
}) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const [query, search] = useState("");
  const [filter, setFilter] = useState("");
  const [source, setSource] = useState("");
  const [mode, setMode] = useState<"import" | "now">("import");
  const live = mode === "now" && !!comparison;
  const labels = {
    same: t("Same", "Không đổi"),
    newer: t("Updated", "Đã đổi"),
    retired: t("Newly withdrawn", "Mới rút"),
    restored: t("Restored", "Khôi phục"),
    unknown: t("Check", "Cần kiểm tra"),
  };
  const status = (row: FeedRow) => {
    const current = comparison?.[row.id];
    if (!current) return "unknown";
    if (current.version === row.storedVersion) return "same";
    if (current.withdrawn !== row.storedWithdrawn)
      return current.withdrawn ? "retired" : "restored";
    return "newer";
  };
  const categories = (Object.keys(labels) as (keyof typeof labels)[]).map(
    (key) => ({ key, count: rows.filter((row) => status(row) === key).length }),
  );
  const different = rows.length - categories[0].count;
  const needle = query.trim().toUpperCase();
  const selected = rows.filter(
    (row) =>
      (!source || row.source === source) &&
      row.id.includes(needle) &&
      (!filter ||
        (live
          ? status(row) === filter
          : filter === "withdrawn"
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
        {comparison && different > 0 && (
          <span className="fr-alert">
            {different} {t("to check", "cần xem")}
          </span>
        )}
      </summary>
      {comparison && (
        <div
          className="fr-mode"
          role="group"
          aria-label={t("Compare versions", "So sánh phiên bản")}
        >
          {(["import", "now"] as const).map((m) => (
            <button
              type="button"
              key={m}
              aria-pressed={live === (m === "now")}
              onClick={() => {
                setMode(m);
                setFilter("");
              }}
            >
              {m === "now"
                ? t("Compare with inbox", "So với hộp thư")
                : t("Import receipt", "Biên nhận")}
            </button>
          ))}
        </div>
      )}
      {live && (
        <div className="fr-delta">
          <div className="fr-grid" aria-hidden="true">
            {rows.map((row) => (
              <i
                key={row.id}
                data-delta={status(row)}
                title={row.id + " · " + labels[status(row)]}
              />
            ))}
          </div>
          <div className="fr-keys">
            {categories.map(
              ({ key, count }) =>
                count > 0 && (
                  <button
                    type="button"
                    data-delta={key}
                    key={key}
                    aria-pressed={filter === key}
                    onClick={() => {
                      setFilter(filter === key ? "" : key);
                      search("");
                      setSource("");
                    }}
                  >
                    <strong>{count}</strong>
                    {labels[key]}
                  </button>
                ),
            )}
          </div>
        </div>
      )}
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
          aria-label={
            live
              ? t("Inbox comparison", "So sánh hộp thư")
              : t("Import outcome", "Kết quả từng mã")
          }
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="">{t("All results", "Mọi kết quả")}</option>
          {live ? (
            categories.map(({ key }) => (
              <option key={key} value={key}>
                {labels[key]}
              </option>
            ))
          ) : (
            <>
              {" "}
              {Object.entries(outcomeNames).map(([key, label]) => (
                <option key={key} value={key}>
                  {label[+vi]}
                </option>
              ))}
              <option value="withdrawn">
                {t("Stored as withdrawn", "Đã rút khi lưu")}
              </option>
            </>
          )}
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
          <table
            aria-label={
              live ? t("Inbox versions", "Phiên bản trong hộp thư") : title
            }
          >
            <thead>
              <tr>
                <th scope="col">{t("Record", "Mã")}</th>
                <th scope="col">
                  {live ? t("Stored", "Đã lưu") : t("Received", "Nhận")}
                </th>
                <th scope="col">
                  {live ? t("Now", "Hiện tại") : t("Stored", "Đã lưu")}
                </th>
              </tr>
            </thead>
            <tbody>
              {selected.map((row) => (
                <tr key={row.id}>
                  <th scope="row">
                    <code>{row.id}</code>
                    <div>
                      {live ? (
                        <>
                          <i data-delta={status(row)} />
                          {labels[status(row)]}
                        </>
                      ) : (
                        <>
                          <i data-stat={row.outcome} />
                          {outcomeNames[row.outcome][+vi]}
                        </>
                      )}
                    </div>
                  </th>
                  {!live && version(row.version, row.withdrawn)}
                  {version(row.storedVersion, row.storedWithdrawn)}
                  {live &&
                    (comparison[row.id] ? (
                      version(
                        comparison[row.id]!.version,
                        comparison[row.id]!.withdrawn,
                      )
                    ) : (
                      <td>—</td>
                    ))}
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
