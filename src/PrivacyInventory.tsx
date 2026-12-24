import { useState } from "react";
import { ArrowUpRight, ShieldCheck } from "lucide-react";
import {
  privacyInventory,
  type PrivacyField,
} from "../shared/privacyInventory";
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
  vi,
  onOpen,
}: {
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
              "Current fields and visible history only. Earlier revision text isn’t checked.",
              "Chỉ rà trường hiện tại và lịch sử hiển thị. Chưa rà nội dung các phiên bản cũ.",
            )}
          </small>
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
