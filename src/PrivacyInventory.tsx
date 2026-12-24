import { useState } from "react";
import { ArrowUpRight, ShieldCheck } from "lucide-react";
import {
  privacyInventory,
  type PrivacyField,
} from "../shared/privacyInventory";
import PrivacyCaseList from "./PrivacyCaseList";
import type { PrivacyCase, RevisionPrivacy } from "../shared/revisionPrivacy";
import type { PrivacyKind } from "../shared/privacy";
import type { Item } from "../shared/work";
import { categories } from "./Privacy";
import "./privacyInventory.css";

const names: Record<PrivacyField, [string, string]> = {
  title: ["Title", "Tiêu đề"],
  evidence: ["Evidence", "Bằng chứng"],
  source: ["Source", "Nguồn"],
  author: ["Author", "Tác giả"],
  reviewer: ["Reviewer", "Người duyệt"],
  note: ["Note", "Ghi chú"],
  history: ["History", "Lịch sử"],
};

export default function PrivacyInventory({
  items,
  clockOffset,
  vi,
  onOpen,
  scan,
  report,
  cases,
  review,
  busy,
}: {
  clockOffset: number;
  scan?: () => void;
  report?: RevisionPrivacy;
  cases?: PrivacyCase[];
  review?: (
    action: string,
    input?: Record<string, unknown>,
  ) => Promise<boolean>;
  busy: boolean;
  items: Item[];
  vi: boolean;
  onOpen: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const t = (en: string, vn: string) => (vi ? vn : en);
  // Derive from the same permission-filtered records as the list on every open render.
  const matches = open ? privacyInventory(items) : [];
  const position = new Map(items.map((item, i) => [item.id, i + 1]));
  return (
    <details
      className="panel ws-box privacy-inventory"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        <ShieldCheck size={17} />{" "}
        {t(
          "Check visible records for sensitive data",
          "Rà dữ liệu nhạy cảm trên phiếu hiển thị",
        )}
      </summary>
      {open && (
        <>
          <div className="privacy-totals" role="status">
            <strong>
              {matches.length} / {items.length}
            </strong>
            <span>
              {t(
                "Flagged by local rules",
                "Phiếu có cảnh báo theo quy tắc cục bộ",
              )}
            </span>
          </div>
          <small>
            {t(
              "Browser scan · current fields and visible events",
              "Trình duyệt · trường hiện tại và sự kiện hiển thị",
            )}
          </small>
          {scan && (
            <section className="revision-check">
              <button
                className="btn"
                type="button"
                disabled={busy}
                onClick={scan}
              >
                {t(
                  "Scan saved versions on server",
                  "Rà phiên bản lưu trên máy chủ",
                )}
              </button>
              {report && (
                <div role="status" className="revision-summary">
                  {report.unreadable > 0 && (
                    <strong className="ws-error">
                      {t("Incomplete scan", "Chưa rà đủ")} · {report.unreadable}{" "}
                      {t(
                        "missing or unreadable",
                        "bản thiếu hoặc không đọc được",
                      )}
                    </strong>
                  )}
                  <dl>
                    <div>
                      <dt>{t("Flagged records", "Phiếu có cảnh báo")}</dt>
                      <dd>
                        {report.flaggedRecords} / {report.records}
                      </dd>
                    </div>
                    <div>
                      <dt>
                        {t(
                          "Flagged versions / scanned",
                          "Bản có cảnh báo / đã rà",
                        )}
                      </dt>
                      <dd>
                        {report.flaggedRevisions} / {report.revisions}
                      </dd>
                    </div>
                  </dl>
                  <small>
                    {t(
                      "Saved versions include the latest snapshot. One version may trigger several categories.",
                      "Tính cả bản lưu mới nhất. Một bản có thể có nhiều loại cảnh báo.",
                    )}
                  </small>
                  {report.flaggedRevisions > 0 && (
                    <ul>
                      {(Object.keys(categories) as PrivacyKind[]).map(
                        (kind) => {
                          const count = report.categories[kind];
                          return count > 0 ? (
                            <li key={kind}>
                              <span>{categories[kind][+vi]}</span>
                              <meter
                                min={0}
                                max={report.revisions}
                                value={count}
                                aria-label={categories[kind][+vi]}
                              />
                              <b>{count}</b>
                            </li>
                          ) : null;
                        },
                      )}
                    </ul>
                  )}
                </div>
              )}
              {report &&
                review &&
                report.flaggedRevisions > 0 &&
                (cases ? (
                  <PrivacyCaseList
                    clockOffset={clockOffset}
                    rows={cases}
                    incomplete={report.unreadable > 0}
                    vi={vi}
                    position={position}
                    busy={busy}
                    open={onOpen}
                    send={review}
                  />
                ) : (
                  <button
                    type="button"
                    className="btn"
                    disabled={busy}
                    onClick={() => void review("privacyCases")}
                  >
                    {t(
                      "Review flagged versions",
                      "Xử lý phiên bản có cảnh báo",
                    )}
                  </button>
                ))}
            </section>
          )}
          {matches.map(({ id, fields }) => (
            <div className="privacy-hit" key={id}>
              <button type="button" className="btn" onClick={() => onOpen(id)}>
                {t("Record", "Phiếu")} {position.get(id)}{" "}
                <ArrowUpRight size={15} />
              </button>
              <dl>
                {fields.map(({ field, kinds }) => (
                  <div key={field}>
                    <dt>{names[field][+vi]}</dt>
                    <dd>{kinds.map((k) => categories[k][+vi]).join(", ")}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </>
      )}
    </details>
  );
}
