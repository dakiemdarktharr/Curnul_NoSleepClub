import type { ReviewAvailability } from "./session.js";

export const slotMs = 30 * 60_000;
export const horizonMs = 14 * 86_400_000;
export const freshnessMs = 86_400_000;
export const maxSlots = 48;

export function fresh(checkedAt: number, now: number) {
  return (
    Number.isSafeInteger(checkedAt) &&
    checkedAt > 0 &&
    checkedAt <= now &&
    now - checkedAt < freshnessMs
  );
}

// An explicit empty declaration pauses bookings. Returning to manual
// scheduling requires an opt-out and a revision check on each new booking.
export function permits(
  row: ReviewAvailability | undefined,
  start: number,
  now: number,
) {
  return (
    row === undefined ||
    row.manual === true ||
    (fresh(row.checkedAt, now) && row.starts.includes(start))
  );
}
