import { withoutVerifiedMirrors } from "./verifiedCouponTransactions";
import type { DecryptedCoupon } from "@/types/coupon";
import { companyKey } from "./companyName";
import {
  isHiddenLedgerRow,
  ledgerAmountFromTransaction,
  ledgerAmountFromUsage,
} from "./couponLedger";
import { couponUsedValue } from "./couponTotals";
import { israelDaysUntil, israelYearMonth } from "./israelTime";

/**
 * One definition of "how much did I save", shared by the statistics screen,
 * the company breakdown and the widget.
 *
 * Saving is what a coupon was worth minus what it cost — but only for the part
 * actually spent. A ₪100 coupon bought for ₪80 and half used saved ₪10, not
 * ₪20: the unspent half may still expire. A coupon that cost nothing (a gift,
 * an employer perk) is not a saving at all; it is money received, and is
 * counted separately so it does not inflate the savings figure.
 *
 * A one-time coupon is a bundled product: an item, counted but never summed,
 * unless a real cost was entered, which makes it a purchase and puts its money
 * back with every other coupon's.
 */

type SavingsCoupon = Pick<DecryptedCoupon, "value" | "used_value" | "ledger_used_value"> & {
  cost?: number | null;
  is_one_time?: boolean | null;
};

/** Cost 0 (or missing) with a real face value: received, not bought. */
export function isGiftCoupon(coupon: { value?: number | null; cost?: number | null }): boolean {
  return (coupon.cost ?? 0) <= 0 && (coupon.value ?? 0) > 0;
}

/** Explicit cost === 0 with a real face value (a true gift/perk, not missing cost). */
export function isExplicitGiftCoupon(coupon: {
  value?: number | null;
  cost?: number | null;
  is_one_time?: boolean | null;
}): boolean {
  return coupon.cost === 0 && (coupon.value ?? 0) > 0 && !coupon.is_one_time;
}

/** Cost was never entered (null/undefined) on a face-value coupon. */
export function isMissingCostCoupon(coupon: {
  value?: number | null;
  cost?: number | null;
  is_one_time?: boolean | null;
}): boolean {
  return coupon.cost == null && (coupon.value ?? 0) > 0 && !coupon.is_one_time;
}

/**
 * Received rather than bought: cost nothing and is worth money, or is a
 * one-time coupon (which has no face value to speak of).
 */
export function isReceivedCoupon(coupon: {
  value?: number | null;
  cost?: number | null;
  is_one_time?: boolean | null;
}): boolean {
  if ((coupon.cost ?? 0) > 0) return false;
  return (coupon.value ?? 0) > 0 || coupon.is_one_time === true;
}

/**
 * A one-time coupon is a bundled product, not money saved: it shows up as a count
 * with no money attached. Bought for real money it is a purchase, not a gift, so
 * its money counts exactly like any other coupon's.
 */

/**
 * The money a received coupon puts in the gift figure. A one-time coupon without a
 * real cost is an item: it is counted there, never summed.
 */
export function receivedGiftValue(coupon: {
  value?: number | null;
  cost?: number | null;
  is_one_time?: boolean | null;
}): number {
  if (!isReceivedCoupon(coupon)) return 0;
  return isOneTimeItem(coupon) ? 0 : coupon.value ?? 0;
}
export function isOneTimeItem(coupon: {
  is_one_time?: boolean | null;
  cost?: number | null;
}): boolean {
  return coupon.is_one_time === true && (coupon.cost ?? 0) <= 0;
}

/**
 * Share of every shekel spent that was saved: (value - cost) / value.
 * A one-time coupon without a real cost is an item, so it has no rate at all.
 */
export function savingsRate(coupon: SavingsCoupon): number {
  const value = coupon.value ?? 0;
  if (value <= 0 || isGiftCoupon(coupon) || isOneTimeItem(coupon)) return 0;
  return Math.max(0, value - (coupon.cost ?? 0)) / value;
}

/** Spent so far, never more than the coupon's face value. */
function spent(coupon: Pick<DecryptedCoupon, "value" | "used_value" | "ledger_used_value">): number {
  return Math.min(Math.max(0, couponUsedValue(coupon)), Math.max(0, coupon.value ?? 0));
}

/** Money saved on what was actually spent from a bought coupon. */
export function realizedSavings(coupon: SavingsCoupon): number {
  return spent(coupon) * savingsRate(coupon);
}

/** Money spent from coupons that were received for free. */
export function giftValueUsed(coupon: SavingsCoupon): number {
  return isGiftCoupon(coupon) ? spent(coupon) : 0;
}

export function totalRealizedSavings(coupons: SavingsCoupon[]): number {
  return coupons.reduce((sum, coupon) => sum + realizedSavings(coupon), 0);
}

// ------------------------------------------------------------ by usage date

export type UsageLedgerRow = {
  coupon_id: number;
  timestamp: string | null;
  used_amount: number | null;
  details: string | null;
  action: string | null;
};

export type TransactionLedgerRow = {
  id?: number;
  reference_number?: string | null;
  coupon_id: number;
  transaction_date: string | null;
  usage_amount: number | null;
  recharge_amount: number | null;
  location: string | null;
  source: string | null;
};

type SpendEvent = { at: number; amount: number; recorded: boolean };

/**
 * When each shekel of a coupon was spent.
 *
 * Reads the ledger the same way the coupon history does (hidden audit rows
 * out, loadings ignored), then trusts `couponUsedValue` for the total: the dated
 * rows are kept oldest first up to that total, and any spending the ledger
 * never recorded (legacy imports) is dated to when the coupon was added, which
 * is also where the history screen shows it. Those backfilled events carry
 * `recorded: false`, so a caller can tell a dated spend from a guess: the money
 * is real, the day is not.
 */
export function spendEvents(
  coupon: Pick<DecryptedCoupon, "value" | "used_value" | "ledger_used_value" | "date_added">,
  usage: UsageLedgerRow[],
  transactions: TransactionLedgerRow[]
): SpendEvent[] {
  const dated: SpendEvent[] = [];
  for (const row of usage) {
    if (isHiddenLedgerRow(row.details || row.action || "")) continue;
    const amount = -ledgerAmountFromUsage(row.used_amount);
    const at = row.timestamp ? Date.parse(row.timestamp) : NaN;
    if (amount > 0 && Number.isFinite(at)) dated.push({ at, amount, recorded: true });
  }
  for (const row of withoutVerifiedMirrors(transactions)) {
    if (isHiddenLedgerRow(row.location || row.source || "")) continue;
    const amount = -ledgerAmountFromTransaction(row.recharge_amount, row.usage_amount);
    const at = row.transaction_date ? Date.parse(row.transaction_date) : NaN;
    if (amount > 0 && Number.isFinite(at)) dated.push({ at, amount, recorded: true });
  }
  dated.sort((a, b) => a.at - b.at);

  let left = spent(coupon);
  const events: SpendEvent[] = [];
  for (const event of dated) {
    if (left <= 0.005) break;
    const amount = Math.min(event.amount, left);
    events.push({ at: event.at, amount, recorded: true });
    left -= amount;
  }
  const added = coupon.date_added ? Date.parse(coupon.date_added) : NaN;
  if (left > 0.005 && Number.isFinite(added)) events.push({ at: added, amount: left, recorded: false });
  return events;
}

/**
 * When a one-time coupon was used, or null when nothing dates it.
 *
 * A used one-time coupon belongs to the month it was used, which can be months
 * after it was added. Its own usage and transaction rows say when, read through
 * the same filters as every other ledger read: a hidden Multipass audit row or a
 * verified mirror is not a second use, and must not pick the month.
 */
export function oneTimeUsedAt(
  coupon: { date_added?: string | null },
  usage: UsageLedgerRow[],
  transactions: TransactionLedgerRow[]
): number | null {
  const visibleUsage = usage.filter((row) => !isHiddenLedgerRow(row.details || row.action || ""));
  const visibleTx = withoutVerifiedMirrors(transactions).filter(
    (row) => !isHiddenLedgerRow(row.location || row.source || "")
  );
  const used = [
    ...visibleUsage.map((row) => Date.parse(String(row.timestamp ?? ""))),
    ...visibleTx.map((row) => Date.parse(String(row.transaction_date ?? ""))),
  ]
    .filter((stamp) => Number.isFinite(stamp))
    .sort((a, b) => b - a)[0];
  const stamp = used ?? (coupon.date_added ? Date.parse(coupon.date_added) : NaN);
  return Number.isFinite(stamp) ? stamp : null;
}

/** Savings per calendar month in Asia/Jerusalem, keyed `"YYYY-MM"`. */
export function savingsByMonth(
  coupons: Pick<DecryptedCoupon, "id" | "value" | "cost" | "used_value" | "ledger_used_value" | "date_added">[],
  usage: UsageLedgerRow[],
  transactions: TransactionLedgerRow[]
): Record<string, number> {
  const usageById = groupBy(usage);
  const txById = groupBy(transactions);
  const months: Record<string, number> = {};
  for (const coupon of coupons) {
    const rate = savingsRate(coupon);
    if (rate <= 0) continue;
    for (const event of spendEvents(coupon, usageById.get(coupon.id) ?? [], txById.get(coupon.id) ?? [])) {
      const key = israelYearMonth(new Date(event.at));
      months[key] = (months[key] ?? 0) + event.amount * rate;
    }
  }
  return months;
}

export type MonthlyBreakdown = {
  saved: number;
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
};

const emptyBreakdown = (): MonthlyBreakdown => ({
  saved: 0,
  giftsUsed: 0,
  usageCount: 0,
  oneTimeCount: 0,
  missingCostCount: 0,
  missingCostValue: 0,
  rescuedCount: 0,
  topCompany: null,
  topCompanySaved: 0,
  topCouponName: null,
  topCouponSaved: 0,
});

/** Detailed per-month breakdown in Asia/Jerusalem, keyed `"YYYY-MM"`. */
export function monthlySavingsBreakdown(
  coupons: Array<
    Pick<DecryptedCoupon, "id" | "value" | "used_value" | "ledger_used_value" | "date_added"> &
      Partial<Pick<DecryptedCoupon, "company" | "expiration" | "is_one_time" | "purpose" | "status">> & {
        cost?: number | null;
      }
  >,
  usage: UsageLedgerRow[],
  transactions: TransactionLedgerRow[]
): Record<string, MonthlyBreakdown> {
  const usageById = groupBy(usage);
  const txById = groupBy(transactions);
  const byMonth: Record<string, MonthlyBreakdown> = {};
  const companySavedByMonth = new Map<string, Map<string, { name: string; saved: number }>>();
  const couponSavedByMonth = new Map<string, Map<number, number>>();
  const couponNameById = new Map<number, string>();
  const missingSeen = new Map<string, Set<number>>();
  const rescuedSeen = new Map<string, Set<number>>();

  const ensure = (key: string) => {
    if (!byMonth[key]) byMonth[key] = emptyBreakdown();
    return byMonth[key];
  };

  for (const coupon of coupons) {
    const cUsage = usageById.get(coupon.id) ?? [];
    const cTx = txById.get(coupon.id) ?? [];
    const company = (coupon.company || "").trim() || "קופון";
    // One brand, one row: the same key the dashboard's company cards group by, so
    // "GoodPharm" and "גוד פארם" do not compete for the top spot.
    const companyId = companyKey(company) || company;
    couponNameById.set(coupon.id, company);

    if (coupon.is_one_time) {
      if (coupon.status === "נוצל") {
        const stamp = oneTimeUsedAt(coupon, cUsage, cTx);
        if (stamp !== null) {
          const bucket = ensure(israelYearMonth(new Date(stamp)));
          bucket.oneTimeCount += 1;
          // An item has no spend events to count below, so its one use is counted
          // here; a one-time purchase counts its uses like any other coupon.
          if (isOneTimeItem(coupon)) bucket.usageCount += 1;
        }
      }
      // An item, and only an item: no money below.
      if (isOneTimeItem(coupon)) continue;
    }

    const rate = savingsRate(coupon);
    const gift = isExplicitGiftCoupon(coupon);
    const missingCost = isMissingCostCoupon(coupon);
    const events = spendEvents(coupon, cUsage, cTx);

    for (const event of events) {
      const key = israelYearMonth(new Date(event.at));
      const bucket = ensure(key);
      bucket.usageCount += 1;

      if (rate > 0) {
        const eventSaved = event.amount * rate;
        bucket.saved += eventSaved;

        let compMap = companySavedByMonth.get(key);
        if (!compMap) {
          compMap = new Map();
          companySavedByMonth.set(key, compMap);
        }
        const companyRow = compMap.get(companyId) ?? { name: company, saved: 0 };
        companyRow.saved += eventSaved;
        compMap.set(companyId, companyRow);

        let coupMap = couponSavedByMonth.get(key);
        if (!coupMap) {
          coupMap = new Map();
          couponSavedByMonth.set(key, coupMap);
        }
        // Keyed by coupon, not by company: "top coupon" must be one coupon, or a
        // company with several coupons reports its total as if it were one of them.
        coupMap.set(coupon.id, (coupMap.get(coupon.id) ?? 0) + eventSaved);
      } else if (gift) {
        bucket.giftsUsed += event.amount;
      } else if (missingCost) {
        bucket.missingCostValue += event.amount;
        let seen = missingSeen.get(key);
        if (!seen) {
          seen = new Set();
          missingSeen.set(key, seen);
        }
        if (!seen.has(coupon.id)) {
          seen.add(coupon.id);
          bucket.missingCostCount += 1;
        }
      }

      if (coupon.expiration) {
        const days = israelDaysUntil(coupon.expiration, new Date(event.at));
        if (days !== null && days >= 0 && days <= 3) {
          let rSeen = rescuedSeen.get(key);
          if (!rSeen) {
            rSeen = new Set();
            rescuedSeen.set(key, rSeen);
          }
          if (!rSeen.has(coupon.id)) {
            rSeen.add(coupon.id);
            bucket.rescuedCount += 1;
          }
        }
      }
    }
  }

  for (const [key, bucket] of Object.entries(byMonth)) {
    const compMap = companySavedByMonth.get(key);
    if (compMap) {
      for (const row of compMap.values()) {
        if (row.saved > bucket.topCompanySaved) {
          bucket.topCompanySaved = row.saved;
          bucket.topCompany = row.name;
        }
      }
    }
    const coupMap = couponSavedByMonth.get(key);
    if (coupMap) {
      for (const [id, val] of coupMap.entries()) {
        if (val > bucket.topCouponSaved) {
          bucket.topCouponSaved = val;
          bucket.topCouponName = couponNameById.get(id) ?? "קופון";
        }
      }
    }
  }

  return byMonth;
}

function groupBy<T extends { coupon_id: number }>(rows: T[]): Map<number, T[]> {
  const map = new Map<number, T[]>();
  for (const row of rows) {
    const list = map.get(row.coupon_id);
    if (list) list.push(row);
    else map.set(row.coupon_id, [row]);
  }
  return map;
}
