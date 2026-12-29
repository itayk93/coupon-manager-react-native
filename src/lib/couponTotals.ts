import type { DecryptedCoupon } from "@/types/coupon";
import { daysUntil } from "./formatDate";

/**
 * One definition of "a coupon that still counts", shared by the dashboard, the
 * wallet hero card and the home-screen widget.
 *
 * These used to be three separate expressions, and they had drifted: the widget
 * counted `status === "פעיל"` and excluded one-time coupons from the balance,
 * so it showed 33 / ₪3,691 while the dashboard showed 35 / ₪4315.21 for the
 * same wallet. Import from here rather than re-deriving the rule.
 */
export function isSpendableCoupon(coupon: DecryptedCoupon): boolean {
  return coupon.status !== "נוצל";
}

export function couponUsedValue(coupon: { used_value?: number | null; ledger_used_value?: number }): number {
  return Math.max(coupon.used_value ?? 0, coupon.ledger_used_value ?? 0);
}

export function couponRemainingValue(coupon: DecryptedCoupon): number {
  const left = (coupon.value ?? 0) - couponUsedValue(coupon);
  // Agorot, not floats: a face value built from 0.1 + 0.2 minus 0.3 spent leaves a
  // residue that reads as "not used" and keeps a spent coupon active at ₪0.00.
  // A negative balance is left alone on purpose (see couponLedgerBalances.test.ts).
  return Math.round(left * 100) / 100;
}

/**
 * Balance to announce right after recording usage. The server returns the stored
 * total, which can trail the ledger, so the lower of the two readings wins.
 * `added` is null when it is unknown how much of a batch was inserted.
 */
export function remainingAfterUsage(coupon: DecryptedCoupon, newStoredUsed: number, added: number | null): number {
  const left = Math.min((coupon.value ?? 0) - newStoredUsed, couponRemainingValue(coupon) - (added ?? 0));
  return Math.max(0, Math.round(left * 100) / 100);
}

export function isCouponUsed(coupon: DecryptedCoupon): boolean {
  return coupon.status === "נוצל" || couponRemainingValue(coupon) <= 0;
}

export function isCouponExpired(coupon: DecryptedCoupon, now = new Date()): boolean {
  if (!coupon.expiration) return false;
  const days = daysUntil(coupon.expiration, now);
  return days !== null && days < 0;
}

/**
 * A coupon that can be spent right now: not used and not yet expired.
 *
 * This is the predicate for "available" balances and active counts. It is
 * deliberately separate from `isSpendableCoupon`, which also counts coupons
 * that have already expired — those still live in the wallet (shown under the
 * expired section) but are no longer spendable, so they must not inflate the
 * money a person can walk into a shop with today.
 */
export function isAvailableCoupon(coupon: DecryptedCoupon, now = new Date()): boolean {
  return !isCouponUsed(coupon) && !isCouponExpired(coupon, now);
}

/**
 * Total still available to spend. One-time coupons are included: their whole
 * face value is spendable until they are marked used, which is exactly what the
 * wallet balance means to the user. Expired coupons are left out.
 */
export function totalRemainingValue(coupons: DecryptedCoupon[]): number {
  return coupons.filter((c) => isAvailableCoupon(c)).reduce((sum, c) => sum + couponRemainingValue(c), 0);
}

