import { useId, useState } from "react";

type Source = "ticket" | "sop";
type Inbox = {
  revision: number;
  pending: { source: Source; id: string; title: string }[];
  links: { ticket: string; sop: string; linkId: string }[];
  history: { ticket: string; sop: string; reason: string; at: string }[];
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
  const [correction, setCorrection] = useState<{
    key: string;
    reason: string;
    approved: boolean;
  } | null>(null);
  const reverseId = useId();
  const confirmId = useId();
  const unlinkId = useId();
  const pending = inbox?.pending ?? [];
  const links = inbox?.links ?? [];
  const history = inbox?.history ?? [];
  const revision = inbox?.revision;
  const reasons = [
    ["wrong_pair", t("Wrong pair", "Liên kết nhầm")],
    ["duplicate", t("Duplicate", "Trùng lặp")],
    ["other", t("Other", "Khác")],
  ];
  const tickets = pending.filter((row) => row.source === "ticket");
  const sops = pending.filter((row) => row.source === "sop");
  const ticket = tickets.find((row) => row.id === selected.ticket);
  const sop = sops.find((row) => row.id === selected.sop);
  const pair =
    ticket && sop
      ? JSON.stringify([revision, ticket.id, ticket.title, sop.id, sop.title])
      : "";

  function sync(source: Source) {
    setConfirmed("");
    setCorrection(null);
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
        {ticket && sop && revision !== undefined && (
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
                setCorrection(null);
                send("link", { ticket: ticket.id, sop: sop.id, revision });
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
        {links.map(({ ticket, sop, linkId }) => {
          const key = JSON.stringify([revision, linkId, ticket, sop]);
          const label = `${ticket} ↔ ${sop}`;
          const edit = correction?.key === key ? correction : null;
          return (
            <div key={key} className="ws-event ws-stack">
              <div className="ws-row">
                <b>
                  Ticket <code>{ticket}</code> ↔ SOP <code>{sop}</code>
                </b>
                <button
                  type="button"
                  className="btn"
                  aria-expanded={!!edit}
                  disabled={!linkId || revision === undefined}
                  aria-label={
                    edit
                      ? t("Cancel", "Hủy")
                      : t(`Unlink ${label}`, `Gỡ liên kết ${label}`)
                  }
                  onClick={() => {
                    setConfirmed("");
                    setCorrection(
                      edit ? null : { key, reason: "", approved: false },
                    );
                  }}
                >
                  {edit ? t("Cancel", "Hủy") : t("Unlink", "Gỡ liên kết")}
                </button>
              </div>
              {edit && (
                <>
                  <label>
                    {t("Reason", "Lý do")}
                    <select
                      name="reason"
                      aria-label={t("Reason", "Lý do")}
                      value={edit.reason}
                      onChange={(e) =>
                        setCorrection({
                          key,
                          reason: e.target.value,
                          approved: false,
                        })
                      }
                    >
                      <option value="">
                        {t("Choose a reason", "Chọn lý do")}
                      </option>
                      {reasons.map(([value, text]) => (
                        <option key={value} value={value}>
                          {text}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="ws-row">
                    <input
                      id={unlinkId}
                      type="checkbox"
                      disabled={!edit.reason}
                      checked={edit.approved}
                      onChange={(e) =>
                        setCorrection({ ...edit, approved: e.target.checked })
                      }
                    />
                    <label htmlFor={unlinkId}>
                      {t(
                        `I confirm unlinking ${label}.`,
                        `Tôi xác nhận gỡ liên kết ${label}.`,
                      )}
                    </label>
                  </div>
                  <button
                    type="button"
                    className="btn ws-danger"
                    disabled={busy || !edit.reason || !edit.approved}
                    onClick={() => {
                      setCorrection(null);
                      setConfirmed("");
                      send("unlink", {
                        ticket,
                        sop,
                        linkId,
                        revision,
                        reason: edit.reason,
                      });
                    }}
                  >
                    {t("Confirm unlink", "Xác nhận gỡ")}
                  </button>
                </>
              )}
            </div>
          );
        })}
      </section>

      <section className="panel ws-box">
        <h2>
          {t("Unlink history", "Lịch sử gỡ liên kết")} · {history.length}
        </h2>
        {history.map(({ ticket, sop, at, reason }, i) => (
          <p className="ws-event" key={i}>
            <code>{ticket}</code> ↔ <code>{sop}</code> ·{" "}
            {reasons.find(([value]) => value === reason)?.[1] ??
              t("Unknown reason", "Chưa rõ lý do")}{" "}
            ·{" "}
            <time dateTime={at}>
              {new Date(at).toLocaleString(vi ? "vi-VN" : "en-US")}
            </time>
          </p>
        ))}
      </section>
    </fieldset>
  );
}
