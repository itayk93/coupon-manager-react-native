import { expiringWidgetCoupons } from "./widgetExpiry";
import { loadWidgetDebugOverride } from "./widgetDebugOverride";
import { celebrationHeadline, currentCelebration, type MonthlyCelebrationContext } from "./celebrationScene";
import { expiredInMonth } from "./celebrationTrigger";
import {
  israelDayOfMonth,
  israelMidnightInstant,
  israelMonthLabel,
  israelYearMonth,
  nextYearMonth,
  parseYearMonth,
  previousYearMonth,
} from "./israelTime";
import type { DecryptedCoupon } from "@/types/coupon";
import { prepareWidgetLogos } from "@/lib/widgetLogos";
import { couponRemainingValue, isAvailableCoupon, totalRemainingValue } from "@/lib/couponTotals";
import { MAX_WIDGET_COUPONS, widgetSelection } from "@/lib/widgetSelection";
import {
  setWidgetData,
  type WidgetMonthlyRecap,
  type WidgetPayload,
  type WidgetCouponPayload,
} from "../../modules/coupon-widget";

export { MAX_WIDGET_COUPONS } from "@/lib/widgetSelection";

const UPCOMING_WINDOW_DAYS = 31;
const MAX_UPCOMING = 8;

function toWidgetCoupon(coupon: DecryptedCoupon): WidgetCouponPayload {
  const remaining = couponRemainingValue(coupon);
  return {
    id: coupon.id,
    publicId: coupon.public_id ?? null,
    company: coupon.company || "קופון",
    code: coupon.code || "",
    remainingValue: Number.isFinite(remaining) ? remaining : 0,
    expiration: coupon.expiration ?? null,
    logoFile: null,
    cardExp: coupon.card_exp ?? null,
    cvv: coupon.cvv ?? null,
    purpose: coupon.is_one_time ? coupon.purpose?.trim() || null : null,
  };
}

/**
 * Precomputes everything the native widgets render, so neither platform has to
 * know about coupon business rules, encryption, or logo resolution.
 *
 * The counts and balance deliberately use the same predicate as the dashboard
 * (`isAvailableCoupon`) so the widget and the app can never disagree.
 */
export function buildWidgetPayload(coupons: DecryptedCoupon[]): WidgetPayload {
  const spendable = coupons.filter((c) => isAvailableCoupon(c));

  const chosen = widgetSelection(spendable).slice(0, MAX_WIDGET_COUPONS);

  const selected = chosen.map(toWidgetCoupon);

  // Every spendable coupon expiring within the week, soonest first. Drives the
  // mascot scene and the "show me what's expiring" tap target.
  const expiring = expiringWidgetCoupons(spendable);

  const minDays = expiring.length ? expiring[0].days : null;
  const urgentCoupon = expiring.length ? toWidgetCoupon(expiring[0].coupon) : null;

  // The widget recomputes the scene from these dates at every midnight, so it
  // walks from "7 days" down to "today" without the app being opened. A month
  // ahead covers a phone that sits untouched for weeks; the cap keeps the
  // shared payload tiny.
  const upcoming = expiringWidgetCoupons(spendable, new Date(), UPCOMING_WINDOW_DAYS)
    .slice(0, MAX_UPCOMING)
    .map((e) => toWidgetCoupon(e.coupon));

  // Tapping the widget opens the coupons list filtered to exactly these.
  // Swift decodes this as [String]. Never let an absent legacy public_id
  // serialize as null inside the array, because one null would invalidate the
  // complete widget payload and make the native widget fall back to zeroes.
  const expiringIds = expiring
    .map((e) => e.coupon.public_id)
    .filter((id): id is string => typeof id === "string" && id.length > 0);

  let mascotTier = 1;
  if (minDays !== null) {
    if (minDays <= 0) mascotTier = 5;
    else if (minDays === 1) mascotTier = 4;
    else if (minDays <= 4) mascotTier = 3;
    else if (minDays <= 7) mascotTier = 2;
  }

  const rawTotal = totalRemainingValue(coupons);
  const totalValue = Number.isFinite(rawTotal) ? rawTotal : 0;

  // Only the coupons the user actually chose (max 4). An expiring coupon is
  // never auto-added here — the mascot scene already handles urgency, and the
  // medium/large lists must show exactly what was picked.
  return {
    updatedAt: new Date().toISOString(),
    activeCouponsCount: spendable.length,
    oneTimeCouponsCount: spendable.filter((coupon) => coupon.is_one_time === true).length,
    totalRemainingValue: totalValue,
    coupons: selected,
    urgentCoupon,
    urgentDaysRemaining: minDays,
    upcoming,
    mascotTier,
    expiringCount: expiring.length,
    expiringIds,
    celebration: null,
    celebrationText: null,
    celebrationUntil: null,
    monthlyRecap: null,
  };
}

/**
 * Computes the scheduled 1st-of-month recap window for the widget.
 * On the 1st of the month (Israel), covers [1st 00:00, 2nd 00:00) for last month.
 * On any other day, pre-schedules [next 1st 00:00, next 2nd 00:00) for the
 * current month so the widget flips at midnight without needing the app open.
 */
export function buildWidgetMonthlyRecap(
  coupons: DecryptedCoupon[],
  savingsByMonthMap: Record<string, number> | undefined,
  now: Date = new Date()
): WidgetMonthlyRecap | null {
  if (!savingsByMonthMap) return null;
  const currentYm = israelYearMonth(now);
  const isFirst = israelDayOfMonth(now) === 1;
  const targetYm = isFirst ? previousYearMonth(currentYm) : currentYm;
  const displayYm = isFirst ? currentYm : nextYearMonth(currentYm);
  const parsed = parseYearMonth(displayYm);
  if (!parsed) return null;

  const saved = Math.round(savingsByMonthMap[targetYm] ?? 0);
  if (saved <= 0) return null;

  const previousSaved = Math.round(savingsByMonthMap[previousYearMonth(targetYm)] ?? 0);
  const startsAt = israelMidnightInstant(parsed.year, parsed.month, 1).toISOString();
  const endsAt = israelMidnightInstant(parsed.year, parsed.month, 2).toISOString();

  return {
    monthKey: targetYm,
    monthLabel: israelMonthLabel(targetYm, false),
    saved,
    previousSaved,
    clean: expiredInMonth(coupons, targetYm) === 0,
    startsAt,
    endsAt,
  };
}

/** Scene labels for the admin debug switcher, index = state number (1..9). */
export const WIDGET_DEBUG_STATES: { state: number; label: string; days: number | null }[] = [
  { state: 1, label: "רגוע · 8+ ימים", days: null },
  { state: 2, label: "שבוע · 7 ימים", days: 7 },
  { state: 3, label: "6 ימים", days: 6 },
  { state: 4, label: "5 ימים", days: 5 },
  { state: 5, label: "4 ימים", days: 4 },
  { state: 6, label: "3 ימים", days: 3 },
  { state: 7, label: "יומיים", days: 2 },
  { state: 8, label: "מחר", days: 1 },
  { state: 9, label: "היום · פג", days: 0 },
];

/**
 * DEBUG (admin only). Forces the home-screen widget into one mascot scene so it
 * can be eyeballed on a real device without waiting for a coupon to actually
 * near its expiry. The real payload is restored on the next coupon change, or
 * immediately via `syncWidget`.
 */
function previewWidgetState(stateNumber: number, coupons: DecryptedCoupon[]): void {
  const base = buildWidgetPayload(coupons);
  const found = WIDGET_DEBUG_STATES.find((s) => s.state === stateNumber);
  const days = found ? found.days : null;

  const sample: WidgetCouponPayload =
    base.coupons[0] ?? {
      id: -1,
      publicId: null as unknown as string,
      company: "רמי לוי",
      code: "1234567890123",
      remainingValue: 80,
      expiration: null,
      logoFile: null,
      cardExp: null,
      cvv: null,
    };

  const expiration =
    days === null ? null : new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

  setWidgetData({
    ...base,
    celebration: null,
    celebrationText: null,
    urgentCoupon: days === null ? null : { ...sample, expiration },
    urgentDaysRemaining: days,
    upcoming: days === null ? [] : [{ ...sample, expiration }],
    expiringCount: days === null ? 0 : 1,
    expiringIds: days === null || !sample.publicId ? [] : [sample.publicId],
    mascotTier: days === null ? 1 : days <= 0 ? 5 : days === 1 ? 4 : days <= 4 ? 3 : 2,
  });
}

/** Celebration scenes the admin debug switcher can force. */
export const WIDGET_DEBUG_CELEBRATIONS: { kind: string; label: string }[] = [
  { kind: "six-seven", label: "6–7 · 67 קופונים!" },
  { kind: "redeemed", label: "✅ קופון נוצל" },
  { kind: "anniversary", label: "🎂 יום שנה" },
  { kind: "milestone", label: "🏆 אבן דרך" },
  { kind: "savings", label: "💰 חיסכון מצטבר" },
  { kind: "monthly", label: "🐷 סיכום חודשי" },
  { kind: "streak", label: "🔥 רצף שימוש" },
  { kind: "rescue", label: "🦸 הצלה ברגע" },
  { kind: "clean", label: "🏅 חודש נקי" },
  { kind: "referral", label: "🤝 חבר הצטרף" },
  { kind: "record", label: "⛰️ שיא ארנק" },
];

/** DEBUG (admin only). Forces a celebration scene onto the small widget. */
function previewWidgetCelebration(kind: string, coupons: DecryptedCoupon[]): void {
  const base = buildWidgetPayload(coupons);
  setWidgetData({
    ...base,
    celebration: kind,
    celebrationText: celebrationHeadline(kind, coupons),
    urgentCoupon: null,
    urgentDaysRemaining: null,
    expiringCount: 0,
    expiringIds: [],
    mascotTier: 1,
  });
}

/** Routes a stored debug token ("1".."9" or a celebration key) to its preview. */
export function applyWidgetDebugToken(token: string, coupons: DecryptedCoupon[]): void {
  if (/^\d+$/.test(token)) previewWidgetState(Number(token), coupons);
  else previewWidgetCelebration(token, coupons);
}

/**
 * Writes the payload, then upgrades it with logos.
 *
 * Deliberately two writes. Copying logo files touches the filesystem and can
 * fail; doing it before the write meant one bad copy discarded the whole
 * payload and left the widget showing stale numbers. Balances and counts are
 * the part that must never be wrong, so they land first.
 */
export async function syncWidget(
  coupons: DecryptedCoupon[],
  /** `companies.image_path` by company name, so logos resolve for companies
   *  that are not in the bundled `logoByCompany` map. */
  imagePathByCompany: Record<string, string | null> = {},
  /** The user's signup date, so an anniversary can be recognised. */
  memberSince: string | null = null,
  mayWrite: () => boolean | Promise<boolean> = () => true,
  savingsByMonthMap?: Record<string, number>
): Promise<void> {
  // Admin debug: a forced state pins the widget until it is cleared, so real
  // coupon changes must not overwrite it.
  const override = await loadWidgetDebugOverride();
  if (override != null) {
    if (!await mayWrite()) return;
    applyWidgetDebugToken(override, coupons);
    return;
  }

  const base = buildWidgetPayload(coupons);
  const prevYm = previousYearMonth(israelYearMonth());
  const prevSaved = savingsByMonthMap?.[prevYm];
  const monthlyContext: MonthlyCelebrationContext | undefined =
    prevSaved != null
      ? { monthKey: prevYm, monthLabel: israelMonthLabel(prevYm, false), saved: prevSaved }
      : undefined;
  const celebration = await currentCelebration(coupons, memberSince, base.urgentDaysRemaining ?? null, monthlyContext);
  const monthlyRecap = buildWidgetMonthlyRecap(coupons, savingsByMonthMap);

  // The expiry fields stay in: the widget drops the scene by itself at
  // `celebrationUntil`, and must fall back to the right mascot without waiting
  // for the app to be opened again.
  const payload: WidgetPayload = {
    ...base,
    monthlyRecap,
    ...(celebration
      ? {
          celebration: celebration.kind,
          celebrationText: celebration.text,
          celebrationUntil: celebration.until,
        }
      : {}),
  };

  if (!await mayWrite()) return;
  setWidgetData(payload);

  if (payload.coupons.length === 0) return;

  try {
    const logos = await prepareWidgetLogos(
      payload.coupons.map((coupon) => ({
        couponId: coupon.id,
        company: coupon.company,
        dbImagePath: imagePathByCompany[coupon.company] ?? null,
      }))
    );

    if (Object.keys(logos).length === 0) return;

    if (!await mayWrite()) return;
    setWidgetData({
      ...payload,
      coupons: payload.coupons.map((coupon) => ({
        ...coupon,
        logoFile: logos[coupon.id] ?? null,
      })),
    });
  } catch (error) {
    // Logos are cosmetic; the numbers are already on screen.
    console.warn("[widget] failed to prepare company logos", error);
  }
}
