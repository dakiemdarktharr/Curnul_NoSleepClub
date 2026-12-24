import type { WorkspaceData } from "../shared/session";
import { slotMs } from "../shared/availability";
import { useSopExpiry } from "./SopImpact";
import "./pairQueue.css";

// The same clock drives the owner summary and the reservation list. A timed-out
// hold can no longer justify counting a signature towards a pending decision.
export function usePairQueue(data: WorkspaceData, clockOffset: number) {
  const now = Date.now() + clockOffset;
  const upcoming = (data.pairDeclines ?? []).filter((s) => s.start > now);
  const held = data.slots.filter((s) => s.start + slotMs > now);
  const deadline = Math.min(
    held.reduce((end, s) => Math.min(end, s.start + slotMs), Infinity),
    upcoming.reduce((end, s) => Math.min(end, s.start), Infinity),
  );
  useSopExpiry(deadline, clockOffset);
  const active = new Map(
    held.filter((s) => s.secondary).map((s) => [s.item, s]),
  );
  const required = data.pairs ?? [];
  const rebook = required.filter((pair) => !active.has(pair.item));
  const signed = required.filter(
    (pair) => active.has(pair.item) && pair.cosigned,
  ).length;
  const waiting = required.length - rebook.length - signed;
  return { rebook, signed, waiting, held, upcoming };
}
export function PairQueue({
  data,
  clockOffset,
  vi,
  open,
}: {
  data: WorkspaceData;
  clockOffset: number;
  vi: boolean;
  open: () => void;
}) {
  const { rebook, signed, waiting } = usePairQueue(data, clockOffset);
  if (!data.pairs?.length) return null;
  const t = (en: string, vn: string) => (vi ? vn : en);
  return (
    <section className="pair-queue">
      <div>
        <strong>{t("Dual reviews", "Duyệt hai người")}</strong>
        <button type="button" onClick={open}>
          {t("Open team schedule", "Mở lịch toàn nhóm")} ↗
        </button>
      </div>
      <dl>
        {[
          [t("To reschedule", "Cần xếp lại"), rebook.length],
          [t("Awaiting second review", "Chờ xác nhận thứ hai"), waiting],
          [t("Ready for final review", "Chờ duyệt chính"), signed],
        ].map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
