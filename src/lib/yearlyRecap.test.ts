import { describe, expect, it } from "vitest";
import { pickYearlyOpening, yearlyRecap, yearlyRecapHasActivity } from "./yearlyRecap";
import type { DecryptedCoupon } from "@/types/coupon";
import type { MonthlyBreakdown } from "./couponSavings";

const bd = (saved: number, topCompany: string | null = "רמי לוי"): MonthlyBreakdown => ({
  saved,
  giftsUsed: 0,
  usageCount: saved > 0 ? 2 : 0,
  oneTimeCount: 0,
  missingCostCount: 0,
  missingCostValue: 0,
  rescuedCount: 0,
  topCompany: saved > 0 ? topCompany : null,
  topCompanySaved: saved > 0 ? saved : 0,
  topCouponName: saved > 0 ? "קופון" : null,
  topCouponSaved: saved > 0 ? saved : 0,
});

const coupons: DecryptedCoupon[] = [];

describe("yearlyRecap", () => {
  const now = new Date("2026-06-15T10:00:00Z");

  it("sums the elapsed months of the current year only", () => {
    const recap = yearlyRecap(coupons, {
      "2026-01": bd(100),
      "2026-03": bd(250),
      "2026-06": bd(50),
      "2026-12": bd(999), // future month: must not count
      "2025-11": bd(777), // previous year: not in totals
    }, 2026, now);
    expect(recap.totalSaved).toBe(400);
    expect(recap.months).toHaveLength(6);
    expect(recap.previousYearSaved).toBe(777);
  });

  it("marks the best month and the company with the most first places", () => {
    const recap = yearlyRecap(coupons, {
      "2026-01": bd(100, "גוד פארם"),
      "2026-02": bd(300, "רמי לוי"),
      "2026-03": bd(200, "רמי לוי"),
    }, 2026, now);
    expect(recap.bestMonthKey).toBe("2026-02");
    expect(recap.bestMonthSaved).toBe(300);
    expect(recap.topCompany).toBe("רמי לוי");
    expect(recap.topCompanyWins).toBe(2);
    expect(recap.months.find((m) => m.key === "2026-02")?.isBest).toBe(true);
  });

  it("counts only months with activity", () => {
    const recap = yearlyRecap(coupons, {
      "2026-01": bd(100),
      "2026-02": bd(0),
      "2026-04": bd(50),
    }, 2026, now);
    expect(recap.monthsActive).toBe(2);
  });

  it("treats a past year as complete (12 months)", () => {
    const recap = yearlyRecap(coupons, { "2025-12": bd(10) }, 2025, now);
    expect(recap.months).toHaveLength(12);
    expect(recap.totalSaved).toBe(10);
  });
});

describe("yearlyRecapHasActivity", () => {
  it("is false for an empty year", () => {
    const recap = yearlyRecap(coupons, {}, 2026, new Date("2026-06-15T10:00:00Z"));
    expect(yearlyRecapHasActivity(recap)).toBe(false);
  });
});

describe("pickYearlyOpening", () => {
  const january = new Date("2027-01-03T09:00:00Z");
  const february = new Date("2027-02-03T09:00:00Z");
  const breakdown = { "2026-05": bd(200), "2026-09": bd(120) };

  it("opens the previous year's story on the first January visit", () => {
    const recap = pickYearlyOpening({
      now: january,
      lastSeenYear: null,
      coupons,
      breakdown,
      isOnHomeRoute: true,
    });
    expect(recap?.year).toBe(2026);
    expect(recap?.totalSaved).toBe(320);
  });

  it("does not open outside January", () => {
    const recap = pickYearlyOpening({
      now: february,
      lastSeenYear: null,
      coupons,
      breakdown,
      isOnHomeRoute: true,
    });
    expect(recap).toBeNull();
  });

  it("does not open twice for the same year", () => {
    const recap = pickYearlyOpening({
      now: january,
      lastSeenYear: 2026,
      coupons,
      breakdown,
      isOnHomeRoute: true,
    });
    expect(recap).toBeNull();
  });

  it("skips a year with no activity", () => {
    const recap = pickYearlyOpening({
      now: january,
      lastSeenYear: null,
      coupons,
      breakdown: {},
      isOnHomeRoute: true,
    });
    expect(recap).toBeNull();
  });

  it("skips when deep-linked away from home", () => {
    const recap = pickYearlyOpening({
      now: january,
      lastSeenYear: null,
      coupons,
      breakdown,
      isOnHomeRoute: false,
    });
    expect(recap).toBeNull();
  });
});
