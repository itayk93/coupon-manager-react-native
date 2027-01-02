import type { DecryptedCoupon } from "@/types/coupon";
import { couponRemainingValue } from "./couponTotals";
import type { MonthlyBreakdown } from "./couponSavings";
import {
  israelMidnightInstant,
  israelMonthBounds,
  israelMonthLabel,
  israelParts,
  israelYearMonth,
  previousYearMonth,
} from "./israelTime";

/**
 * What a month came to: what was saved, and what was let go.
 *
 * Pure over the wallet and the savings/breakdown map, so any month (current or
 * historical) can be summarized consistently in Asia/Jerusalem time.
 */

export type MonthlyRecap = {
  /** `"YYYY-MM"` in Asia/Jerusalem. */
  key: string;
  label: string;
  shortLabel: string;
  saved: number;
  previousSaved: number;
  /** Positive when this month beat the last one. */
  delta: number;
  giftsUsed: number;
  usageCount: number;
  oneTimeCount: number;
  missingCostCount: number;
  missingCostValue: number;
  rescuedCount: number;
  topCompany: string | null;
  topCompanySaved: number;
  topCouponName: string | null;
  topCouponSaved: number;
  /** Spendable coupons that reached their date this month with money left. */
  lostCount: number;
  lostValue: number;
  /** True when nothing expired unused. */
  clean: boolean;
  isCurrentMonth: boolean;
  isBestMonth: boolean;
};

/** Coupons that expired inside `[startMs, endMs)` (Israel calendar) with money still on them. */
function lostInBounds(coupons: DecryptedCoupon[], startMs: number, endMs: number): DecryptedCoupon[] {
  return coupons.filter((coupon) => {
    if (coupon.status === "נוצל") return false;
    if (couponRemainingValue(coupon) <= 0) return false;
    if (!coupon.expiration) return false;
    const match = coupon.expiration.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) {
      const expMidnight = israelMidnightInstant(
        Number(match[1]),
        Number(match[2]),
        Number(match[3])
      ).getTime();
      return expMidnight >= startMs && expMidnight < endMs;
    }
    const expiry = new Date(coupon.expiration);
    if (Number.isNaN(expiry.getTime())) return false;
    const ms = expiry.getTime();
    return ms >= startMs && ms < endMs;
  });
}

function readSaved(
  map: Record<string, number | MonthlyBreakdown>,
  key: string
): number {
  const entry = map[key];
  if (entry == null) return 0;
  return typeof entry === "number" ? entry : entry.saved;
}

function readBreakdown(
  map: Record<string, number | MonthlyBreakdown>,
  key: string
): MonthlyBreakdown | null {
  const entry = map[key];
  if (!entry || typeof entry === "number") return null;
  return entry;
}

export function monthlyRecap(
  coupons: DecryptedCoupon[],
  savingsOrBreakdown: Record<string, number | MonthlyBreakdown>,
  now: Date = new Date(),
  targetYearMonth?: string
): MonthlyRecap {
  const currentYm = israelYearMonth(now);
  const key = targetYearMonth || currentYm;
  const prevKey = previousYearMonth(key);
  const isCurrentMonth = key === currentYm;

  const saved = readSaved(savingsOrBreakdown, key);
  const previousSaved = readSaved(savingsOrBreakdown, prevKey);
  const breakdown = readBreakdown(savingsOrBreakdown, key);

  const bounds = israelMonthBounds(key);
  // For the current month, only days already passed can have lost anything;
  // coupons expiring today or later are still rescuable.
  let cutoffMs = bounds.endMs;
  if (isCurrentMonth) {
    const parts = israelParts(now);
    // The cutoff is today's midnight in Israel. When Intl cannot say which day that is, the fallback
    // has to be one calendar or the other - the device's - and not the device's year and month with
    // Israel's day of month, which lands in the wrong month on the first days of one.
    const todayStart = parts
      ? israelMidnightInstant(parts.y, parts.m, parts.d).getTime()
      : new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    cutoffMs = Math.min(bounds.endMs, todayStart);
  }
  const lost = lostInBounds(coupons, bounds.startMs, cutoffMs);

  let maxSaved = 0;
  for (const k of Object.keys(savingsOrBreakdown)) {
    const v = readSaved(savingsOrBreakdown, k);
    if (v > maxSaved) maxSaved = v;
  }

  return {
    key,
    label: israelMonthLabel(key, true),
    shortLabel: israelMonthLabel(key, false),
    saved,
    previousSaved,
    delta: saved - previousSaved,
    giftsUsed: breakdown?.giftsUsed ?? 0,
    usageCount: breakdown?.usageCount ?? 0,
    oneTimeCount: breakdown?.oneTimeCount ?? 0,
    missingCostCount: breakdown?.missingCostCount ?? 0,
    missingCostValue: breakdown?.missingCostValue ?? 0,
    rescuedCount: breakdown?.rescuedCount ?? 0,
    topCompany: breakdown?.topCompany ?? null,
    topCompanySaved: breakdown?.topCompanySaved ?? 0,
    topCouponName: breakdown?.topCouponName ?? null,
    topCouponSaved: breakdown?.topCouponSaved ?? 0,
    lostCount: lost.length,
    lostValue: lost.reduce((sum, coupon) => sum + couponRemainingValue(coupon), 0),
    clean: lost.length === 0,
    isCurrentMonth,
    isBestMonth: saved > 0 && saved >= maxSaved,
  };
}
