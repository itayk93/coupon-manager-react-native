import type { DecryptedCoupon } from "@/types/coupon";
import type { MonthlyBreakdown } from "./couponSavings";
import { formatYearMonth, israelMonthLabel, israelYearMonth, parseYearMonth } from "./israelTime";
import { monthlyRecap } from "./monthlyRecap";

/**
 * The year, summed up from its months.
 *
 * Aggregates the same MonthlyRecap math month by month, so a year can be told
 * as a story (Spotify Wrapped style) without a second source of truth for the
 * numbers. Pure; `now` is injectable for tests.
 */

export type YearlyMonthPoint = {
  key: string;
  shortLabel: string;
  saved: number;
  isBest: boolean;
};

export type YearlyRecap = {
  year: number;
  /** Months with any recorded activity (savings, gifts, usages or losses). */
  monthsActive: number;
  totalSaved: number;
  totalGiftsUsed: number;
  totalUsageCount: number;
  totalOneTimeCount: number;
  totalRescuedCount: number;
  totalLostValue: number;
  totalLostCount: number;
  bestMonthKey: string | null;
  bestMonthLabel: string | null;
  bestMonthSaved: number;
  /** Company that took first place in the most months of the year. */
  topCompany: string | null;
  topCompanyWins: number;
  /** Previous year's total, for the "more than last year" line. */
  previousYearSaved: number;
  months: YearlyMonthPoint[];
};

export function yearlyRecap(
  coupons: DecryptedCoupon[],
  breakdown: Record<string, MonthlyBreakdown>,
  year?: number,
  now: Date = new Date()
): YearlyRecap {
  const currentYm = israelYearMonth(now);
  const currentParts = parseYearMonth(currentYm);
  const targetYear = year ?? currentParts?.year ?? now.getFullYear();

  // Future months of the current year are excluded; past years are complete.
  const lastMonth = targetYear === currentParts?.year ? currentParts.month : 12;

  let totalSaved = 0;
  let totalGiftsUsed = 0;
  let totalUsageCount = 0;
  let totalOneTimeCount = 0;
  let totalRescuedCount = 0;
  let totalLostValue = 0;
  let totalLostCount = 0;
  let bestMonthKey: string | null = null;
  let bestMonthSaved = 0;
  let monthsActive = 0;
  const wins = new Map<string, number>();
  const months: YearlyMonthPoint[] = [];

  for (let m = 1; m <= lastMonth; m++) {
    const key = formatYearMonth(targetYear, m);
    const recap = monthlyRecap(coupons, breakdown, now, key);
    totalSaved += recap.saved;
    totalGiftsUsed += recap.giftsUsed;
    totalUsageCount += recap.usageCount;
    totalOneTimeCount += recap.oneTimeCount;
    totalRescuedCount += recap.rescuedCount;
    totalLostValue += recap.lostValue;
    totalLostCount += recap.lostCount;
    if (recap.saved > bestMonthSaved) {
      bestMonthSaved = recap.saved;
      bestMonthKey = key;
    }
    if (recap.topCompany) {
      wins.set(recap.topCompany, (wins.get(recap.topCompany) ?? 0) + 1);
    }
    if (
      recap.saved > 0 ||
      recap.giftsUsed > 0 ||
      recap.usageCount > 0 ||
      recap.oneTimeCount > 0 ||
      recap.lostCount > 0
    ) {
      monthsActive += 1;
    }
    months.push({
      key,
      shortLabel: israelMonthLabel(key, false).slice(0, 3),
      saved: Math.round(recap.saved),
      isBest: false,
    });
  }
  for (const point of months) {
    point.isBest = point.key === bestMonthKey && point.saved > 0;
  }

  let topCompany: string | null = null;
  let topCompanyWins = 0;
  for (const [company, count] of wins) {
    if (count > topCompanyWins || (count === topCompanyWins && topCompany === null)) {
      topCompany = company;
      topCompanyWins = count;
    }
  }

  let previousYearSaved = 0;
  const prevPrefix = `${targetYear - 1}-`;
  for (const key of Object.keys(breakdown)) {
    if (key.startsWith(prevPrefix)) {
      previousYearSaved += breakdown[key]?.saved ?? 0;
    }
  }

  return {
    year: targetYear,
    monthsActive,
    totalSaved,
    totalGiftsUsed,
    totalUsageCount,
    totalOneTimeCount,
    totalRescuedCount,
    totalLostValue,
    totalLostCount,
    bestMonthKey,
    bestMonthLabel: bestMonthKey ? israelMonthLabel(bestMonthKey, true) : null,
    bestMonthSaved,
    topCompany,
    topCompanyWins,
    previousYearSaved,
    months,
  };
}

/** A year is worth opening when anything at all happened in it. */
export function yearlyRecapHasActivity(recap: YearlyRecap): boolean {
  return (
    recap.totalSaved > 0 ||
    recap.totalGiftsUsed > 0 ||
    recap.totalUsageCount > 0 ||
    recap.totalOneTimeCount > 0 ||
    recap.totalLostCount > 0
  );
}

/**
 * Spotify Wrapped timing: the yearly story opens once, on the first home
 * visit of January, when the previous year has anything to tell and was not
 * seen yet. Pure so the timing rules are unit-tested.
 */
export function pickYearlyOpening(input: {
  now?: Date;
  lastSeenYear: number | null;
  coupons: DecryptedCoupon[];
  breakdown: Record<string, MonthlyBreakdown>;
  isOnHomeRoute: boolean;
}): YearlyRecap | null {
  if (!input.isOnHomeRoute) return null;
  const now = input.now ?? new Date();
  const parts = parseYearMonth(israelYearMonth(now));
  if (!parts || parts.month !== 1) return null;
  const year = parts.year - 1;
  if (input.lastSeenYear != null && input.lastSeenYear >= year) return null;
  const recap = yearlyRecap(input.coupons, input.breakdown, year, now);
  return yearlyRecapHasActivity(recap) ? recap : null;
}
