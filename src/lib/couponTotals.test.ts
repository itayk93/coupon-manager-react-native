import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { DecryptedCoupon } from "@/types/coupon";
import { couponRemainingValue, isAvailableCoupon, isCouponExpired, isCouponUsed, remainingAfterUsage, totalRemainingValue } from "./couponTotals";

const NOW = new Date(2026, 11, 15, 12, 0);

// totalRemainingValue reads the clock itself, so the clock stands at NOW too.
beforeAll(() => { vi.useFakeTimers({ now: NOW }); });
afterAll(() => { vi.useRealTimers(); });

function inDays(days: number): string {
  return new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() + days, 12).toISOString();
}

function coupon(overrides: Partial<DecryptedCoupon>): DecryptedCoupon {
  return {
    id: 1,
    company: "BuyMe",
    value: 250,
    used_value: 0,
    status: "פעיל",
    expiration: null,
    ...overrides,
  } as DecryptedCoupon;
}

describe("available balance", () => {
  it("excludes expired coupons from the available total", () => {
    const active = coupon({ id: 1, value: 250 });
    const expired = coupon({ id: 2, company: "שופרסל", value: 150, expiration: inDays(-12) });
    expect(totalRemainingValue([active, expired])).toBe(250);
  });

  it("counts a coupon expiring today through the end of the day", () => {
    const today = coupon({ value: 100, expiration: inDays(0) });
    expect(isAvailableCoupon(today, NOW)).toBe(true);
    expect(isCouponExpired(today, NOW)).toBe(false);
    expect(totalRemainingValue([today])).toBe(100);
  });

  it("treats missing expiration as still available", () => {
    expect(totalRemainingValue([coupon({ value: 80, expiration: null })])).toBe(80);
  });

  it("excludes used and ledger-exhausted coupons", () => {
    const used = coupon({ id: 1, value: 100, used_value: 100 });
    const spentViaLedger = coupon({ id: 2, value: 100, used_value: 0, ledger_used_value: 100 });
    expect(isAvailableCoupon(used, NOW)).toBe(false);
    expect(totalRemainingValue([used, spentViaLedger])).toBe(0);
  });
});

describe("couponRemainingValue", () => {
  const coupon = (over: Record<string, unknown>) => ({ id: 1, company: "x", code: "c", value: 100, used_value: 0, status: "פעיל", ...over }) as any;

  it("rounds agorot away instead of leaving floating-point residue", () => {
    // 0.1 + 0.2 is 0.30000000000000004: spent in full, but the difference is a residue.
    const spent = coupon({ value: 0.1 + 0.2, used_value: 0.3 });
    expect(couponRemainingValue(spent)).toBe(0);
    expect(isCouponUsed(spent)).toBe(true);
  });

  it("keeps an over-spent balance negative, but never announces one after a usage", () => {
    expect(couponRemainingValue(coupon({ value: 50, used_value: 80 }))).toBe(-30);
    expect(remainingAfterUsage(coupon({ value: 50, used_value: 80 }), 80, 10)).toBe(0);
  });
});
