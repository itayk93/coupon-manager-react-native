import { israelMidnightInstant, israelParts } from "./israelTime";

/**
 * Date-only vouchers expire at the end of their calendar day in Israel, which is the calendar the
 * app counts in everywhere else. This used to read the day off the device's clock, so a phone in
 * another timezone put a coupon a day further out than the wallet did: the widget said one day
 * left while the app said it expires today.
 */
export function expiringWidgetCoupons<T extends { id: number; expiration?: string | null }>(
  coupons: T[], now = new Date(), withinDays = 7,
): { coupon: T; days: number }[] {
  const parts = israelParts(now);
  const todayMs = parts
    ? Date.UTC(parts.y, parts.m - 1, parts.d)
    : Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return coupons.flatMap((coupon) => {
    if (!coupon.expiration) return [];
    const raw = String(coupon.expiration);
    // A date-only value is the voucher's own day; anything longer is an instant with its own time.
    const match = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    let dayMs: number;
    let deadline: number;
    if (match) {
      const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
      dayMs = Date.UTC(year, month - 1, day);
      deadline = israelMidnightInstant(year, month, day + 1).getTime();
    } else {
      const end = new Date(raw);
      if (!Number.isFinite(end.getTime())) return [];
      const at = israelParts(end);
      dayMs = at ? Date.UTC(at.y, at.m - 1, at.d) : Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate());
      deadline = end.getTime();
    }
    if (!Number.isFinite(deadline) || deadline <= now.getTime()) return [];
    const days = Math.round((dayMs - todayMs) / 86400000);
    return days >= 0 && days <= withinDays ? [{ coupon, days, deadline }] : [];
  }).sort((a, b) => a.deadline - b.deadline || a.coupon.id - b.coupon.id)
    .map(({ coupon, days }) => ({ coupon, days }));
}
