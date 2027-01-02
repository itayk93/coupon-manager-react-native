import { describe, expect, it } from "vitest";
import { isRecapUnseen, pickMonthlyOpeningRecap } from "./monthlyOpening";
import type { DecryptedCoupon } from "@/types/coupon";
import type { MonthlyBreakdown } from "./couponSavings";

const bd = (saved: number): MonthlyBreakdown => ({
  saved,
  giftsUsed: 0,
  usageCount: saved > 0 ? 1 : 0,
  oneTimeCount: 0,
  missingCostCount: 0,
  missingCostValue: 0,
  rescuedCount: 0,
  topCompany: saved > 0 ? "רמי לוי" : null,
  topCompanySaved: saved,
  topCouponName: saved > 0 ? "רמי לוי" : null,
  topCouponSaved: saved,
});

describe("pickMonthlyOpeningRecap", () => {
  const day1 = new Date("2026-12-01T08:00:00Z");
  const day10 = new Date("2026-12-10T08:00:00Z");
  const coupons: DecryptedCoupon[] = [];

  it("returns previous month recap on day 1 when unseen", () => {
    const recap = pickMonthlyOpeningRecap({
      now: day1,
      lastSeenMonth: "2026-10",
      coupons,
      breakdown: { "2026-11": bd(312) },
      isOnHomeRoute: true,
    });
    expect(recap?.key).toBe("2026-11");
    expect(recap?.saved).toBe(312);
  });

  it("still shows on day 10 if user did not open earlier in the month", () => {
    const recap = pickMonthlyOpeningRecap({
      now: day10,
      lastSeenMonth: "2026-10",
      coupons,
      breakdown: { "2026-11": bd(150) },
      isOnHomeRoute: true,
    });
    expect(recap?.key).toBe("2026-11");
  });

  it("skips when deep-linked away from home route", () => {
    const recap = pickMonthlyOpeningRecap({
      now: day1,
      lastSeenMonth: null,
      coupons,
      breakdown: { "2026-11": bd(312) },
      isOnHomeRoute: false,
    });
    expect(recap).toBeNull();
  });

  it("skips when already seen on another device (server seen_at)", () => {
    const recap = pickMonthlyOpeningRecap({
      now: day1,
      lastSeenMonth: null,
      serverSummaries: [
        {
          user_id: 1,
          month: "2026-11",
          saved: 312,
          gifts_used: 0,
          lost_value: 0,
          lost_count: 0,
          usage_count: 1,
          one_time_count: 0,
          missing_cost_count: 0,
          rescued_count: 0,
          top_company: "רמי לוי",
          top_coupon_name: "רמי לוי",
          previous_saved: 0,
          definition_version: 1,
          computed_at: "2026-12-01T00:10:00Z",
          seen_at: "2026-12-01T06:00:00Z",
        },
      ],
      coupons,
      breakdown: { "2026-11": bd(312) },
      isOnHomeRoute: true,
    });
    expect(recap).toBeNull();
  });

  it("skips for a brand-new user who joined in the current month", () => {
    const recap = pickMonthlyOpeningRecap({
      now: day10,
      lastSeenMonth: null,
      coupons,
      breakdown: { "2026-11": bd(50) },
      memberSince: "2026-12-02T10:00:00Z",
      isOnHomeRoute: true,
    });
    expect(recap).toBeNull();
  });

  it("skips when previous month had zero activity", () => {
    const recap = pickMonthlyOpeningRecap({
      now: day1,
      lastSeenMonth: null,
      coupons,
      breakdown: {},
      isOnHomeRoute: true,
    });
    expect(recap).toBeNull();
  });
});

describe("isRecapUnseen", () => {
  it("counts the phone's own marker, not only the server's", () => {
    const base = { month: "2026-11", isCurrent: false, saved: 120 };
    // The recap was dismissed with no connection: the phone knows, the server never heard.
    expect(isRecapUnseen({ ...base, serverSeenAt: null, lastSeenMonth: "2026-11" })).toBe(false);
    expect(isRecapUnseen({ ...base, serverSeenAt: null, lastSeenMonth: "2026-12" })).toBe(false);
    // Nothing says it was seen.
    expect(isRecapUnseen({ ...base, serverSeenAt: null, lastSeenMonth: null })).toBe(true);
    // A marker from an earlier month does not cover a later one.
    expect(isRecapUnseen({ ...base, serverSeenAt: null, lastSeenMonth: "2026-10" })).toBe(true);
    // The old rule, which read only the server: this is the dot that never went away.
    const oldRule = !base.isCurrent && base.saved > 0 && !null;
    expect(oldRule).toBe(true);
  });

  it("leaves the current month and an empty month alone", () => {
    expect(isRecapUnseen({ month: "2026-12", isCurrent: true, saved: 120, lastSeenMonth: null })).toBe(false);
    expect(isRecapUnseen({ month: "2026-11", isCurrent: false, saved: 0, lastSeenMonth: null })).toBe(false);
    expect(isRecapUnseen({ month: "2026-11", isCurrent: false, saved: 120, serverSeenAt: "2026-12-01T06:00:00Z" })).toBe(false);
  });
});
