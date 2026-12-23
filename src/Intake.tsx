import { useId, useState } from "react";

type Source = "ticket" | "sop";
type Inbox = {
  pending: { source: Source; id: string; title: string }[];
  links: { ticket: string; sop: string }[];
};
type Props = {
  vi: boolean;
  inbox: Inbox | null | undefined;
  send: (action: string, fields: Record<string, unknown>) => void;
  busy: boolean;
};

export default function Intake({ vi, inbox, send, busy }: Props) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const [reverse, setReverse] = useState(false);
  const [selected, setSelected] = useState({ ticket: "", sop: "" });
  const [confirmed, setConfirmed] = useState("");
  const reverseId = useId();
  const confirmId = useId();
  const pending = inbox?.pending ?? [];
  const links = inbox?.links ?? [];
  const tickets = pending.filter((row) => row.source === "ticket");
  const sops = pending.filter((row) => row.source === "sop");
  const ticket = tickets.find((row) => row.id === selected.ticket);
  const sop = sops.find((row) => row.id === selected.sop);
  const pair =
    ticket && sop
      ? JSON.stringify([ticket.id, ticket.title, sop.id, sop.title])
      : "";

  function sync(source: Source) {
    setConfirmed("");
    send("sync", { source, reverse });
  }

  function picker(source: Source, rows: Inbox["pending"]) {
    const label = source === "ticket" ? "Ticket" : "SOP";
    return (
      <label>
        {label}
        <select
          name={source}
          aria-label={label}
          disabled={!rows.length}
          value={
            rows.some((row) => row.id === selected[source])
              ? selected[source]
              : ""
          }
          onChange={(event) => {
            setConfirmed("");
            setSelected({ ...selected, [source]: event.target.value });
          }}
        >
          <option value="">
            {rows.length
              ? t("Choose a record", "Chọn bản ghi")
              : t("None pending", "Không có bản ghi chờ")}
          </option>
          {rows.map((row) => (
            <option key={row.id} value={row.id}>
              {row.id} · {row.title}
            </option>
          ))}
        </select>
      </label>
    );
  }

  return (
    <fieldset className="ws-stack" disabled={busy} aria-busy={busy}>
      <section className="panel ws-box ws-stack">
        <h2>{t("Import sample records", "Nhập bản ghi mẫu")}</h2>
        <p>
          {t(
            "Both sources are read-only simulations. No live systems or real records are connected. Linking never publishes a credential.",
            "Hai nguồn mô phỏng chỉ cho phép đọc. Không kết nối hệ thống hay dữ liệu thật. Liên kết không tự công khai chứng nhận.",
          )}
        </p>
        <div className="ws-row">
          <button type="button" className="btn" onClick={() => sync("ticket")}>
            {t("Sync tickets", "Đồng bộ ticket")}
          </button>
          <button type="button" className="btn" onClick={() => sync("sop")}>
            {t("Sync SOPs", "Đồng bộ SOP")}
          </button>
        </div>
        <div className="ws-row">
          <input
            id={reverseId}
            type="checkbox"
            checked={reverse}
            onChange={(e) => setReverse(e.target.checked)}
          />
          <label htmlFor={reverseId}>
            {t(
              "Read records in reverse order",
              "Đọc bản ghi theo thứ tự ngược",
            )}
          </label>
        </div>
      </section>

      <section className="panel ws-box ws-stack">
        <h2>{t("Review a pair", "Đối chiếu hai bản ghi")}</h2>
        <p role="status">
          {t("Pending", "Chờ liên kết")} · {tickets.length} ticket ·{" "}
          {sops.length} SOP
        </p>
        {(!tickets.length || !sops.length) && (
          <small>
            {t(
              "You need one pending record from each source to link a pair.",
              "Cần một bản ghi đang chờ từ mỗi nguồn để tạo liên kết.",
            )}
          </small>
        )}
        {picker("ticket", tickets)}
        {picker("sop", sops)}
        {ticket && sop && (
          <>
            <div className="ws-hint">
              <p>
                <b>{ticket.id}</b> · {ticket.title}
              </p>
              <p>
                <b>{sop.id}</b> · {sop.title}
              </p>
            </div>
            <div className="ws-row">
              <input
                id={confirmId}
                type="checkbox"
                checked={confirmed === pair}
                onChange={(e) => setConfirmed(e.target.checked ? pair : "")}
              />
              <label htmlFor={confirmId}>
                {t(
                  "I confirm both records describe the same outcome.",
                  "Tôi xác nhận hai bản ghi thuộc cùng một kết quả.",
                )}
              </label>
            </div>
            <button
              className="btn primary"
              type="button"
              disabled={busy || confirmed !== pair}
              onClick={() => {
                setConfirmed("");
                send("link", { ticket: ticket.id, sop: sop.id });
              }}
            >
              {t("Link records", "Liên kết bản ghi")}
            </button>
          </>
        )}
      </section>

      <section className="panel ws-box">
        <h2>
          {t("Confirmed links", "Liên kết đã xác nhận")} · {links.length}
        </h2>
        {links.map((link) => (
          <p key={JSON.stringify([link.ticket, link.sop])} className="ws-event">
            Ticket <code>{link.ticket}</code> ↔ SOP <code>{link.sop}</code>
          </p>
        ))}
      </section>
    </fieldset>
  );
}
