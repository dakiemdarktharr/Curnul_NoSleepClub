import { useEffect, useState } from "react";
import { CalendarX2 } from "lucide-react";
import type { WorkspaceData } from "../shared/session";
import type { Item } from "../shared/work";
import { slotMs } from "../shared/availability";
import "./slotReplies.css";

type Reply = NonNullable<WorkspaceData["slotReplies"]>[number];
const statuses = ["pending", "accepted", "declined"] as const;
function labels(vi: boolean) {
  return vi
    ? {
        pending: "Chờ trả lời",
        accepted: "Đã nhận ca",
        declined: "Đã từ chối ca",
      }
    : {
        pending: "Awaiting reply",
        accepted: "Slot accepted",
        declined: "Slot declined",
      };
}

function range(start: number, vi: boolean) {
  const formatter = new Intl.DateTimeFormat(vi ? "vi-VN" : "en-GB", {
    day: "numeric",
    month: "short",
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "shortOffset",
  });
  return formatter.formatRange(start, start + slotMs);
}

export function ReplySummary({
  rows,
  records,
  vi,
  open,
}: {
  rows: Reply[];
  records: Item[];
  vi: boolean;
  open: (id: string) => void;
}) {
  const names = new Map(records.map((item) => [item.id, item.title]));
  const visible = rows
    .filter((r) => names.has(r.item))
    .sort((a, b) => a.start - b.start);
  if (!visible.length) return null;
  return (
    <details className="panel ws-box slot-summary">
      <summary>
        {vi ? "Phản hồi lịch duyệt" : "Review slot replies"} · {visible.length}
      </summary>
      <div className="slot-counts">
        {statuses.map((status) => (
          <div key={status} data-phase={status}>
            <b>{visible.filter((r) => r.status === status).length}</b>
            {labels(vi)[status]}
          </div>
        ))}
      </div>
      {visible.map((row) => (
        <button type="button" key={row.item} onClick={() => open(row.item)}>
          <b>{names.get(row.item)} ↗</b>
          <span>
            {range(row.start, vi)} · {labels(vi)[row.status]}
          </span>
        </button>
      ))}
    </details>
  );
}

export function SlotReply({
  vi,
  row,
  owner,
  busy,
  send,
}: {
  vi: boolean;
  row: Reply;
  owner: boolean;
  busy: boolean;
  send: (action: string, fields: Record<string, unknown>) => Promise<boolean>;
}) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const accepted = row.status === "accepted";
  const declined = row.status === "declined";
  const when = range(row.start, vi);
  function respond(response: "accepted" | "declined") {
    if (busy || declined) return;
    if (
      response === "declined" &&
      !window.confirm(
        when +
          "\n" +
          t(
            "Release this slot? The contribution will stay assigned to you.",
            "Hủy giữ ca này? Bạn vẫn được giao duyệt phiếu.",
          ),
      )
    )
      return;
    void send("replySlot", {
      id: row.item,
      booking: row.booking,
      expected: row.status,
      response,
    });
  }
  return (
    <section className="slot-reply" data-phase={row.status}>
      <strong>{labels(vi)[row.status]}</strong>
      <time dateTime={new Date(row.start).toISOString()}>{when}</time>
      {declined ? (
        <span>
          {owner
            ? t(
                "Slot released. Choose another time.",
                "Đã nhả ca. Chọn giờ khác.",
              )
            : t(
                "Slot released. Review assignment unchanged.",
                "Đã nhả ca. Bạn vẫn được giao duyệt phiếu.",
              )}
        </span>
      ) : (
        !owner && (
          <div className="ws-row">
            {!accepted && (
              <button
                type="button"
                className="btn primary"
                disabled={busy}
                onClick={() => respond("accepted")}
              >
                {t("Accept slot", "Nhận ca")}
              </button>
            )}
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => respond("declined")}
            >
              {accepted
                ? t("Withdraw acceptance", "Rút xác nhận ca")
                : t("Decline slot", "Từ chối ca")}
            </button>
          </div>
        )
      )}
    </section>
  );
}

export function SlotNotices({
  data,
  vi,
  busy,
  clockOffset,
  send,
  open,
}: {
  data: WorkspaceData;
  vi: boolean;
  busy: boolean;
  clockOffset: number;
  send: (action: string, fields: Record<string, unknown>) => Promise<boolean>;
  open: (id: string) => void;
}) {
  const [, tick] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const now = Date.now() + clockOffset;
  const notices = (data.slotNotices ?? []).filter(
    (row) => row.start + slotMs > now,
  );
  const expiry = Math.min(...notices.map((row) => row.start + slotMs));
  useEffect(() => {
    if (!Number.isFinite(expiry)) return;
    const timer = window.setTimeout(
      () => tick((n) => n + 1),
      Math.max(0, expiry - Date.now() - clockOffset + 10),
    );
    return () => window.clearTimeout(timer);
  }, [expiry, clockOffset]);
  if (!notices.length) return null;
  const t = (en: string, vn: string) => (vi ? vn : en);
  const current = new Map(
    data.assignedSlots?.map((row) => [row.start, row.item]),
  );
  const title = t("Cancelled bookings", "Ca đã hủy");
  return (
    <section aria-label={title} className="slot-notices">
      <div className="slot-notice-title">
        <CalendarX2 aria-hidden="true" size={20} />
        <h2 aria-live="polite">
          {title} · {notices.length}
        </h2>
      </div>
      <ul>
        {(expanded ? notices : notices.slice(0, 3)).map((row) => {
          const replacement = current.get(row.start);
          const when = range(row.start, vi);
          return (
            <li key={row.id}>
              <div>
                <time dateTime={new Date(row.start).toISOString()}>{when}</time>
                {replacement && (
                  <button
                    type="button"
                    className="slot-replacement"
                    onClick={() => open(replacement)}
                  >
                    {t("View new booking at this time", "Xem ca mới cùng giờ")}{" "}
                    ↗
                  </button>
                )}
              </div>
              <button
                type="button"
                className="slot-read"
                disabled={busy}
                aria-label={t("Mark as read", "Đánh dấu đã đọc") + " · " + when}
                onClick={() => void send("dismissSlotNotice", { id: row.id })}
              >
                {t("Mark as read", "Đã đọc")}
              </button>
            </li>
          );
        })}
      </ul>
      {notices.length > 3 && (
        <button
          type="button"
          aria-expanded={expanded}
          className="slot-more"
          onClick={() => setExpanded(!expanded)}
        >
          {expanded
            ? t("Show fewer", "Thu gọn")
            : t("View all", "Xem tất cả") + " · " + notices.length}
        </button>
      )}
    </section>
  );
}
