import type { DecryptedCoupon } from "@/types/coupon";
import { couponRemainingValue, isSpendableCoupon, totalRemainingValue } from "./couponTotals";
import { isGiftCoupon, totalRealizedSavings } from "./couponSavings";
import {
  endOfIsraelDay,
  israelDayOfMonth,
  israelDaysUntil,
  israelMidnightInstant,
  israelMonthBounds,
  israelYearMonth,
  previousYearMonth,
} from "./israelTime";

export { endOfIsraelDay };

/**
 * Which celebration scene, if any, the home-screen widget should show today.
 *
 * Pure on purpose: the caller supplies the wallet, the clock and what has
 * already been celebrated, so the rules are testable without a device.
 */

export type CelebrationKind =
  | "six-seven"
  | "redeemed"
  | "rescue"
  | "anniversary"
  | "record"
  | "milestone"
  | "savings"
  | "clean"
  | "monthly";

export type CelebrationState = {
  /** ISO date (yyyy-MM-dd) the user signed up, if known. */
  memberSince?: string | null;
  /** Highest wallet value ever seen, so a new high can be recognised. */
  walletRecord?: number | null;
  /** `kind:token` strings already celebrated — one entry per milestone reached. */
  celebrated?: string[];
  /** Previous Israel calendar month realized savings, for days 1..3 monthly trigger. */
  previousMonthSaved?: number | null;
};

export type CelebrationPick = {
  kind: CelebrationKind;
  /** Stable id for this specific milestone, e.g. "milestone:25". Stored once shown. */
  token: string;
};

/** Coupon counts worth a scene. Passing 24 -> 25 is an event; 26 is not. */
export const COUNT_STEPS = [5, 10, 25, 50, 100, 250];

/** Exact wallet count, matching the dashboard and widget balance rules. */
export function pickSixSevenCelebration(coupons: DecryptedCoupon[], state: CelebrationState = {}): CelebrationPick | null {
  if (coupons.filter(isSpendableCoupon).length !== 67 || state.celebrated?.includes("six-seven:67")) return null;
  return { kind: "six-seven", token: "six-seven:67" };
}
/** Shekel savings worth a scene. */
export const SAVINGS_STEPS = [1000, 5000, 10_000, 25_000, 50_000, 100_000];

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function parseDateOnly(raw: string | null | undefined): Date | null {
  if (!raw) return null;
  const value = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T00:00:00` : raw;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

/** Full years between two dates, counting only completed anniversaries. */
export function completedYears(from: Date, now: Date): number {
  let years = now.getFullYear() - from.getFullYear();
  const beforeAnniversary =
    now.getMonth() < from.getMonth() ||
    (now.getMonth() === from.getMonth() && now.getDate() < from.getDate());
  if (beforeAnniversary) years -= 1;
  return years;
}

/** True on the calendar day the signup date recurs. */
function isAnniversaryToday(from: Date, now: Date): boolean {
  return from.getMonth() === now.getMonth() && from.getDate() === now.getDate();
}

/** The highest step the value has reached, or null below the first step. */
function reachedStep(value: number, steps: number[]): number | null {
  let hit: number | null = null;
  for (const step of steps) if (value >= step) hit = step;
  return hit;
}

/** Money saved so far — the same figure the statistics screen shows. */
export function lifetimeSavings(coupons: DecryptedCoupon[]): number {
  return totalRealizedSavings(coupons);
}

/**
 * Count and savings steps the wallet already stands on. Recorded silently the
 * first time the widget sees a wallet (fresh install, cleared memory), so a
 * step reached long ago is never celebrated as if it just happened.
 */
export function baselineCelebrationTokens(coupons: DecryptedCoupon[]): string[] {
  const tokens: string[] = [];
  const countStep = reachedStep(coupons.filter(isSpendableCoupon).length, COUNT_STEPS);
  if (countStep) tokens.push(`milestone:${countStep}`);
  const savingsStep = reachedStep(lifetimeSavings(coupons), SAVINGS_STEPS);
  if (savingsStep) tokens.push(`savings:${savingsStep}`);
  return tokens;
}

/** Spendable coupons that expired inside `yearMonth` (Israel calendar) with money still on them. */
export function expiredInMonth(coupons: DecryptedCoupon[], yearMonth: string): number {
  const { startMs, endMs } = israelMonthBounds(yearMonth);
  return coupons.filter((coupon) => {
    if (coupon.status === "נוצל") return false;
    if (couponRemainingValue(coupon) <= 0) return false;
    if (!coupon.expiration) return false;
    const match = coupon.expiration.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) {
      const expMs = israelMidnightInstant(Number(match[1]), Number(match[2]), Number(match[3])).getTime();
      return expMs >= startMs && expMs < endMs;
    }
    const end = parseDateOnly(coupon.expiration);
    if (!end) return false;
    const ms = end.getTime();
    return ms >= startMs && ms < endMs;
  }).length;
}

/**
 * Picks today's celebration, or null when there is nothing to celebrate.
 *
 * Order matters: rarer events win, so a first anniversary is never buried by a
 * routine monthly recap. Anything already in `celebrated` is skipped, which is
 * what stops the same milestone reappearing every single sync.
 */
export function pickCelebration(
  coupons: DecryptedCoupon[],
  state: CelebrationState = {},
  now: Date = new Date()
): CelebrationPick | null {
  const seen = new Set(state.celebrated ?? []);
  const spendable = coupons.filter(isSpendableCoupon);

  const special = pickSixSevenCelebration(coupons, state);
  const candidates: CelebrationPick[] = special ? [special] : [];

  const joined = parseDateOnly(state.memberSince);
  if (joined) {
    const years = completedYears(joined, now);
    if (years >= 1 && isAnniversaryToday(joined, now)) {
      candidates.push({ kind: "anniversary", token: `anniversary:${years}` });
    }
  }

  const wallet = totalRemainingValue(coupons);
  // No stored high yet (first run, reinstall) means no baseline to beat: the
  // caller records the current wallet instead, so a record is a real record.
  // Any new high is a record. A scene holds the widget for a day, so this can
  // fire at most once a day. Whole shekels, so float noise never counts.
  const previousRecord = state.walletRecord;
  const walletShekels = Math.round(wallet);
  if (previousRecord != null && walletShekels > 0 && walletShekels > Math.round(previousRecord)) {
    candidates.push({ kind: "record", token: `record:${walletShekels}` });
  }

  const dayOfMonth = israelDayOfMonth(now);
  const currentYm = israelYearMonth(now);
  const prevYm = previousYearMonth(currentYm);

  // Only in the first three days of a month (Israel time), looking at the
  // completed previous month. "monthly" outranks "clean" and "milestone".
  if (dayOfMonth <= 3) {
    const prevSaved = state.previousMonthSaved ?? 0;
    if (prevSaved > 0) {
      candidates.push({ kind: "monthly", token: `monthly:${prevYm}` });
    }
    if (spendable.length > 0 && expiredInMonth(coupons, prevYm) === 0) {
      candidates.push({ kind: "clean", token: `clean:${prevYm}` });
    }
  }

  const countStep = reachedStep(spendable.length, COUNT_STEPS);
  if (countStep) candidates.push({ kind: "milestone", token: `milestone:${countStep}` });

  const savingsStep = reachedStep(lifetimeSavings(coupons), SAVINGS_STEPS);
  if (savingsStep) candidates.push({ kind: "savings", token: `savings:${savingsStep}` });

  return candidates.find((candidate) => !seen.has(candidate.token)) ?? null;
}

// ------------------------------------------------------------- redemption

/** A coupon spent this close to its expiry was rescued, not just used. */
export const RESCUE_WINDOW_DAYS = 3;

/** Longest company name the small widget headline can carry before wrapping badly. */
const MAX_COMPANY_CHARS = 18;

export type RedeemedCoupon = {
  company?: string | null;
  value?: number | null;
  cost?: number | null;
  expiration?: string | null;
  is_one_time?: boolean | null;
};

export type RedemptionCelebration = {
  kind: "redeemed" | "rescue";
  /** One line with the amount written into it, for the widget's single slot. */
  text: string;
  /** The same moment with the amount taken out, for a layout that shows the
   *  number separately and large. Never quotes a figure. */
  headline: string;
  /** The money this moment is about: rescued, or saved. 0 when there is none. */
  amount: number;
  /** The scene comes down at this instant — the next midnight in Israel. */
  until: Date;
};

const shekelsText = (value: number) => `₪${Math.round(value).toLocaleString("en-US")}`;

/**
 * The scene for a coupon that was just spent to the end.
 *
 * `rescuedAmount` is what this last usage took off the balance — the money
 * that would have been lost had the coupon expired instead.
 */
export function redemptionCelebration(
  coupon: RedeemedCoupon,
  rescuedAmount: number,
  now: Date = new Date()
): RedemptionCelebration {
  const rawName = (coupon.company || "").trim() || "הקופון";
  const company = rawName.length > MAX_COMPANY_CHARS ? `${rawName.slice(0, MAX_COMPANY_CHARS - 1)}…` : rawName;
  const until = endOfIsraelDay(now);

  const days = israelDaysUntil(coupon.expiration, now);
  if (days !== null && days >= 0 && days <= RESCUE_WINDOW_DAYS) {
    const quotable = !coupon.is_one_time && rescuedAmount > 0;
    const text = quotable
      ? `הצלת ${shekelsText(rescuedAmount)} רגע לפני שפג`
      : `הצלת את ${company} רגע לפני שפג`;
    return {
      kind: "rescue",
      text,
      headline: `הצלת את ${company} רגע לפני שפג`,
      amount: quotable ? Math.round(rescuedAmount) : 0,
      until,
    };
  }

  // Same number the "coupon finished" notification quotes, so the two agree.
  // A gift saved nothing — it was received — so it gets no savings line.
  const saved = isGiftCoupon(coupon) ? 0 : Math.max(0, (coupon.value ?? 0) - (coupon.cost ?? 0));
  const quotable = !coupon.is_one_time && saved > 0;
  const text = quotable
    ? // Second line sits under the mascot; "ש״ח" because "₪" mis-orders in RTL.
      `מימשת את ${company}\nחסכת ${Math.round(saved).toLocaleString("en-US")} ש״ח`
    : `מימשת את ${company}`;
  return {
    kind: "redeemed",
    text,
    headline: `מימשת את ${company}`,
    amount: quotable ? Math.round(saved) : 0,
    until,
  };
}
