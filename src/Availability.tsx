import { useEffect, useState } from "react";
import type { WorkspaceData, ReviewAvailability } from "../shared/session";
import {
  slotMs,
  horizonMs,
  freshnessMs,
  fresh,
  maxSlots,
} from "../shared/availability";
import "./availability.css";

export function confirmManual(vi: boolean, names: string[], start: number) {
  if (!names.length) return true;
  const clock = new Intl.DateTimeFormat(vi ? "vi-VN" : "en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZoneName: "shortOffset",
  });
  return window.confirm(
    [
      vi
        ? "Bạn đã hỏi trực tiếp và nhận được đồng ý cho ca này chưa?"
        : "Have you confirmed this time directly with the following reviewers?",
      names.join(", "),
      clock.format(start) + " – " + clock.format(start + slotMs),
      vi ? "Xác nhận để giữ lịch." : "Confirm to book.",
    ].join("\n"),
  );
}

// Keep the calendar and owner booking controls current in idle tabs.
export function useAvailabilityClock(
  rows?: ReviewAvailability[],
  clockOffset = 0,
) {
  const [, tick] = useState(0);
  const now = Date.now() + clockOffset;
  let next = (Math.floor(now / slotMs) + 1) * slotMs;
  for (const row of rows ?? []) {
    if (row.manual) continue;
    const end = row.checkedAt + freshnessMs;
    if (end > now) next = Math.min(next, end);
  }
  useEffect(() => {
    const timer = window.setTimeout(
      () => tick((n) => n + 1),
      Math.max(0, next - Date.now() - clockOffset + 5),
    );
    return () => window.clearTimeout(timer);
  }, [next, clockOffset]);
  return now;
}

export default function Availability({
  data,
  vi,
  busy,
  send,
  now,
}: {
  data: WorkspaceData;
  vi: boolean;
  busy: boolean;
  now: number;
  send: (action: string, fields: Record<string, unknown>) => Promise<boolean>;
}) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const locale = vi ? "vi-VN" : "en-GB";
  const row = data.availability?.find((r) => r.uid === data.actor.id);
  const [draft, setDraft] = useState(row?.starts ?? []);
  const [focusDay, setDay] = useState("");
  const upcoming = draft.filter((s) => s > now).sort((a, b) => a - b);
  const dates = new Intl.DateTimeFormat(locale, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  const times = new Intl.DateTimeFormat(locale, {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const days = new Map<string, number[]>();
  for (
    let s = (Math.floor(now / slotMs) + 1) * slotMs;
    s <= now + horizonMs;
    s += slotMs
  ) {
    const day = new Date(s).toDateString();
    if (!days.has(day)) days.set(day, []);
    days.get(day)!.push(s);
  }
  const selectedDay = days.has(focusDay) ? focusDay : [...days.keys()][0];
  const slots = days.get(selectedDay)!;
  const names = slots.map((s) => times.format(s));
  const label = (s: number) =>
    names.indexOf(times.format(s)) === names.lastIndexOf(times.format(s))
      ? times.format(s)
      : new Date(s).toLocaleTimeString(locale, {
          hour: "2-digit",
          minute: "2-digit",
          timeZoneName: "shortOffset",
        });
  function returnToManual() {
    if (!row || row.manual || busy) return;
    if (
      window.confirm(
        t(
          "Remove all offered slots and return to manual scheduling? The owner can book after confirming with you directly. Existing bookings remain.",
          "Xóa toàn bộ giờ đã chia sẻ và chuyển sang xác nhận thủ công? Chủ nhóm có thể đặt ca sau khi hỏi trực tiếp và được bạn đồng ý. Lịch đã đặt vẫn giữ nguyên.",
        ),
      )
    )
      void send("setAvailability", { revision: row.revision, manual: true });
  }
  function publish() {
    if (busy || upcoming.some((s) => s <= Date.now())) return;
    const summary = upcoming.length
      ? t(
          `Share ${upcoming.length} free slots with the workspace owner?`,
          `Chia sẻ ${upcoming.length} ca rảnh với chủ nhóm?`,
        )
      : t("Block all new bookings?", "Chặn mọi lịch mới?");
    const rule = t(
      "Only your declared slots can be booked while sharing. Confirm again within 24 hours. Existing bookings stay in place.",
      "Khi chia sẻ, chỉ đặt được ca bạn đã chọn. Cần xác nhận lại trong 24 giờ. Lịch đã đặt vẫn giữ nguyên.",
    );
    if (window.confirm(summary + "\n" + rule))
      void send("setAvailability", {
        revision: row?.revision ?? 0,
        starts: upcoming,
      });
  }
  return (
    <section className="ws-box ws-stack panel av">
      <h2>{t("My review availability", "Giờ rảnh để duyệt")}</h2>
      <div className="av-totals">
        <div>
          <strong>
            {upcoming.length}
            <small> / {maxSlots}</small>
          </strong>
          {t("Selected slots", "Ca đã chọn")}
        </div>
        <div>
          <strong>{upcoming.length / 2}</strong>
          {t("Hours", "Giờ")}
        </div>
      </div>
      <div role="status">
        {!row || row.manual
          ? t("Manual scheduling", "Chủ nhóm xác nhận thủ công")
          : !fresh(row.checkedAt, now) || !row.starts.some((s) => s > now)
            ? t("New bookings paused", "Đã chặn lịch mới")
            : t("Accepting bookings until ", "Nhận lịch mới đến ") +
              new Date(row.checkedAt + freshnessMs).toLocaleString(locale)}
      </div>
      {row && !row.manual && (
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={returnToManual}
        >
          {t("Return to manual scheduling", "Chuyển sang xác nhận thủ công")}
        </button>
      )}
      <label>
        {t("Day", "Ngày")} · {dates.resolvedOptions().timeZone}
        <select value={selectedDay} onChange={(e) => setDay(e.target.value)}>
          {[...days].map(([day, list]) => (
            <option key={day} value={day}>
              {dates.format(list[0])} ·{" "}
              {list.filter((s) => upcoming.includes(s)).length}
            </option>
          ))}
        </select>
      </label>
      <b>{t("30-minute slots", "Ca 30 phút")}</b>
      <div className="av-grid">
        {slots.map((s) => {
          const active = upcoming.includes(s);
          return (
            <button
              type="button"
              value={s}
              key={s}
              disabled={busy || (!active && upcoming.length >= maxSlots)}
              aria-pressed={active}
              onClick={() =>
                setDraft(
                  active ? upcoming.filter((x) => x !== s) : [...upcoming, s],
                )
              }
            >
              {label(s)}
            </button>
          );
        })}
      </div>
      <div className="ws-row">
        <button
          className="btn"
          type="button"
          disabled={busy || !upcoming.length}
          onClick={() => setDraft([])}
        >
          {t("Clear selection", "Bỏ chọn tất cả")}
        </button>
        <button
          className="btn primary"
          type="button"
          disabled={busy}
          onClick={publish}
        >
          {upcoming.length
            ? t("Confirm availability", "Xác nhận giờ rảnh")
            : t("Pause new bookings", "Chặn lịch mới")}
        </button>
      </div>
      <small>
        {t(
          "Only the owner sees your selection. Saving replaces all 14 days. Existing bookings stay in place.",
          "Chỉ chủ nhóm thấy các ca bạn chia sẻ. Lưu sẽ thay toàn bộ lựa chọn trong 14 ngày. Lịch đã đặt vẫn giữ nguyên.",
        )}
      </small>
    </section>
  );
}
