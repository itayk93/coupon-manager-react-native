import type { DecryptedCoupon } from "@/types/coupon";
import type { MonthlyBreakdown } from "./couponSavings";
import { israelYearMonth, previousYearMonth } from "./israelTime";
import { monthlyRecap, type MonthlyRecap } from "./monthlyRecap";
import type { MonthlySummaryRow } from "./monthlySummaries";

export type MonthlyOpeningInput = {
  now?: Date;
  lastSeenMonth: string | null;
  serverSummaries?: MonthlySummaryRow[];
  coupons: DecryptedCoupon[];
  breakdown: Record<string, MonthlyBreakdown>;
  memberSince?: string | null;
  isOnHomeRoute: boolean;
};

/**
 * Decides whether to present the animated first-open-of-month story modal.
 * Pure so every edge case (day 1, day 15, missed months, new user, deep link)
 * can be unit-tested with an injected `now`.
 */
export function pickMonthlyOpeningRecap(input: MonthlyOpeningInput): MonthlyRecap | null {
  if (!input.isOnHomeRoute) return null;

  const now = input.now ?? new Date();
  const currentYm = israelYearMonth(now);
  const prevYm = previousYearMonth(currentYm);

  // User signed up during the current month: nothing to recap from last month.
  if (input.memberSince) {
    const joinedAt = new Date(input.memberSince);
    if (Number.isFinite(joinedAt.getTime()) && israelYearMonth(joinedAt) >= currentYm) {
      return null;
    }
  }

  if (input.lastSeenMonth && input.lastSeenMonth >= prevYm) {
    return null;
  }

  const serverRow = input.serverSummaries?.find((row) => row.month === prevYm);
  if (serverRow?.seen_at) {
    return null;
  }

  const recap = monthlyRecap(input.coupons, input.breakdown, now, prevYm);
  const hasActivity =
    recap.saved > 0 ||
    recap.giftsUsed > 0 ||
    recap.oneTimeCount > 0 ||
    recap.lostCount > 0 ||
    recap.usageCount > 0;

  return hasActivity ? recap : null;
}

/**
 * Whether a month in the recaps list still wears its "unseen" dot.
 *
 * The list used to read only the server's `seen_at`, while the first-open story trusted the phone's
 * own marker first. Dismissing a recap with no connection set the phone's marker and the server write
 * failed quietly, so the month never opened again and kept its dot for good - on that phone and on
 * every other one. Both markers mean the person has seen it, so both count here.
 */
export function isRecapUnseen(input: {
  month: string;
  isCurrent: boolean;
  saved: number;
  serverSeenAt?: string | null;
  lastSeenMonth?: string | null;
}): boolean {
  if (input.isCurrent || !(input.saved > 0)) return false;
  if (input.serverSeenAt) return false;
  if (input.lastSeenMonth && input.lastSeenMonth >= input.month) return false;
  return true;
}
