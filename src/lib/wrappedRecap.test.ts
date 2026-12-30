import { describe, expect, it } from "vitest";
import {
  dayPartOf,
  hourRanks,
  pickWrappedType,
  wrappedYear,
  wrappedYearScenes,
  type WrappedCoupon,
} from "./wrappedRecap";
import type { UsageLedgerRow } from "./couponSavings";

const coupon = (over: Partial<WrappedCoupon> & { id: number }): WrappedCoupon => ({
  value: 100,
  cost: 60,
  used_value: 0,
  date_added: "2025-01-02T07:00:00Z",
  company: "גוד פארם",
  status: "פעיל",
  ...over,
});

const use = (coupon_id: number, timestamp: string, used_amount: number): UsageLedgerRow => ({
  coupon_id,
  timestamp,
  used_amount,
  details: "",
  action: "",
});

describe("pickWrappedType", () => {
  it("applies the four types in order with their thresholds", () => {
    expect(pickWrappedType(0.4, 0.95)).toBe("dealHunter");
    expect(pickWrappedType(0.3, 0.85)).toBe("dealHunter");
    expect(pickWrappedType(0.1, 0.9)).toBe("proUser");
    expect(pickWrappedType(0.4, 0.5)).toBe("collector");
    expect(pickWrappedType(0.1, 0.5)).toBe("starter");
  });
});

describe("hourRanks", () => {
  it("ranks the top three values and lets ties share a rank", () => {
    const hours = Array.from({ length: 24 }, () => 0);
    hours[12] = 31;
    hours[13] = 28;
    hours[17] = 25;
    hours[18] = 25;
    hours[9] = 20;
    const ranks = hourRanks(hours);
    expect(ranks[12]).toBe(1);
    expect(ranks[13]).toBe(2);
    expect(ranks[17]).toBe(3);
    expect(ranks[18]).toBe(3);
    expect(ranks[9]).toBe(0);
    expect(ranks[0]).toBe(0);
  });
});

describe("dayPartOf", () => {
  it("splits the day", () => {
    expect([5, 11, 15, 18, 23, 2].map(dayPartOf)).toEqual(["morning", "noon", "afternoon", "evening", "night", "night"]);
  });
});

describe("wrappedYear", () => {
  const coupons = [
    coupon({ id: 1, used_value: 100, status: "נוצל" }),
    coupon({ id: 2, value: 200, cost: 100, used_value: 50, company: "קרפור" }),
    coupon({ id: 3, value: 50, cost: 0, used_value: 0, company: "ארקפה" }),
  ];
  const usage = [
    use(1, "2025-01-02T10:15:00Z", -40),
    use(1, "2025-02-05T10:20:00Z", -60),
    use(2, "2025-02-06T15:30:00Z", -50),
  ];
  const data = wrappedYear(coupons, usage, [], 2025);

  it("computes saved with the app's definition (value minus cost on the spent part)", () => {
    // coupon 1: 100 spent at 40% = 40; coupon 2: 50 spent at 50% = 25
    expect(Math.round(data.saved)).toBe(65);
    expect(data.months[0]).toBeCloseTo(16, 5);
    expect(data.months[1]).toBeCloseTo(49, 5);
    expect(data.peakMonth).toBe(2);
    expect(data.monthsActive).toBe(2);
  });

  it("counts what was paid, received and used among coupons added in the year", () => {
    expect(data.couponsAdded).toBe(3);
    expect(data.paid).toBe(160);
    expect(data.face).toBe(350);
    expect(data.used).toBe(150);
    expect(data.usedPct).toBe(43);
    expect(data.fullyUsed).toBe(1);
    // The ₪50 gift (cost 0) is not a purchase: the discount is measured over the
    // bought coupons only (₪300 of face), not over everything received (₪350).
    expect(data.boughtFace).toBe(300);
    expect(data.discount).toBeCloseTo(1 - 160 / 300, 5);
    expect(data.type).toBe("collector");
  });

  it("finds the first use, the top company and the milestones", () => {
    expect(data.totalUses).toBe(3);
    expect(data.firstUse?.day).toBe("2025-01-02");
    expect(data.topCompany?.name).toBe("גוד פארם");
    expect(data.topCompany?.uses).toBe(2);
    expect(data.milestones[0].kind).toBe("firstUse");
    expect(data.milestones.some((m) => m.kind === "bigSavingDay")).toBe(true);
  });

  it("builds the hour histogram in Israel time from real timestamps only", () => {
    expect(data.hoursTotal).toBe(3);
    expect(data.hours[12]).toBe(2); // 10:15Z and 10:20Z are 12:15 and 12:20 in winter
    expect(data.hours[17]).toBe(1);
  });

  it("ignores other years", () => {
    const other = wrappedYear(coupons, usage, [], 2024);
    expect(other.totalUses).toBe(0);
    expect(other.previousSaved).toBe(0);
    expect(wrappedYear(coupons, usage, [], 2026).previousSaved).toBeCloseTo(data.saved, 5);
  });
});

describe("wrappedYearScenes", () => {
  it("skips every scene for a user with no usage", () => {
    expect(wrappedYearScenes(wrappedYear([], [], [], 2025))).toEqual([]);
  });

  it("skips scenes that would be empty for a sparse user", () => {
    const sparse = wrappedYear([coupon({ id: 1, used_value: 30 })], [use(1, "2025-03-01T10:00:00Z", -30)], [], 2025);
    const ids = wrappedYearScenes(sparse);
    expect(ids).toContain("nums");
    expect(ids).toContain("saved");
    expect(ids).toContain("type");
    expect(ids).not.toContain("months");
    expect(ids).not.toContain("places");
    expect(ids).not.toContain("hours");
    expect(ids).not.toContain("brand");
    expect(ids).not.toContain("moments");
  });
});

describe("wrappedYear discounts and dates", () => {
  const couponAt = (over: Partial<WrappedCoupon> & { id: number }): WrappedCoupon => ({
    value: 100,
    cost: 60,
    used_value: 0,
    date_added: "2025-01-02T07:00:00Z",
    company: "רמי לוי",
    status: "פעיל",
    ...over,
  });
  const use = (coupon_id: number, timestamp: string, used_amount: number): UsageLedgerRow => ({
    coupon_id,
    timestamp,
    used_amount,
    details: "",
    action: "",
  });

  it("does not read a gift or a missing cost as a 100% discount", () => {
    const coupons = [
      couponAt({ id: 1, value: 100, cost: 80, used_value: 100 }),
      couponAt({ id: 2, value: 400, cost: 0, used_value: 400 }),
      couponAt({ id: 3, value: 500, cost: null, used_value: 0 }),
    ];
    const usage = [use(1, "2025-03-01T10:00:00Z", -100), use(2, "2025-03-02T10:00:00Z", -400)];
    const data = wrappedYear(coupons, usage, [], 2025);
    expect(data.paid).toBe(80);
    expect(data.face).toBe(1000);
    expect(data.boughtFace).toBe(100);
    expect(data.discount).toBeCloseTo(0.2, 5);
    expect(data.type).toBe("starter");
  });

  it("keeps backfilled spending out of every dated claim", () => {
    // Used value with no ledger rows: the money is real, the day is the add date.
    const coupons = [couponAt({ id: 1, value: 100, cost: 60, used_value: 50 })];
    const data = wrappedYear(coupons, [], [], 2025);
    expect(data.saved).toBeCloseTo(20, 5);
    expect(data.totalUses).toBe(1);
    expect(data.firstUse).toBeNull();
    expect(data.milestones).toEqual([]);
    expect(data.hoursTotal).toBe(0);
  });

  it("survives a date_added that does not parse", () => {
    const coupons = [couponAt({ id: 1, date_added: "not-a-date", used_value: 50 })];
    expect(() => wrappedYear(coupons, [use(1, "2025-04-01T10:00:00Z", -50)], [], 2025)).not.toThrow();
    expect(wrappedYear(coupons, [], [], 2025).couponsAdded).toBe(0);
  });

  it("counts one brand once across its spellings", () => {
    const coupons = [
      couponAt({ id: 1, company: "גוד פארם", used_value: 100 }),
      couponAt({ id: 2, company: "GoodPharm", used_value: 100 }),
    ];
    const usage = [use(1, "2025-03-01T10:00:00Z", -100), use(2, "2025-03-02T10:00:00Z", -100)];
    const data = wrappedYear(coupons, usage, [], 2025);
    expect(data.companies).toBe(1);
    expect(data.topCompany?.name).toBe("גוד פארם");
    expect(data.topCompany?.uses).toBe(2);
  });
});

describe("wrappedYear and one-time coupons", () => {
  const oneTime = (over: Partial<WrappedCoupon> & { id: number }): WrappedCoupon =>
    coupon({ is_one_time: true, ...over });

  it("leaves a one-time coupon with no cost out of the money", () => {
    const coupons = [oneTime({ id: 71, value: 150, cost: 0, used_value: 150, status: "נוצל" })];
    const data = wrappedYear(coupons, [use(71, "2025-03-01T10:00:00Z", -150)], [], 2025);
    expect(data.saved).toBe(0);
    expect(data.totalUses).toBe(0);
    expect(data.couponsAdded).toBe(0);
    expect(data.paid).toBe(0);
    expect(data.face).toBe(0);
    expect(data.boughtFace).toBe(0);
    expect(data.discount).toBe(0);
    expect(wrappedYearScenes(data)).toEqual([]);
  });

  it("counts a one-time coupon bought for real money like any other purchase", () => {
    const coupons = [oneTime({ id: 72, value: 150, cost: 140, used_value: 150, status: "נוצל" })];
    const data = wrappedYear(coupons, [use(72, "2025-03-01T10:00:00Z", -150)], [], 2025);
    expect(data.saved).toBeCloseTo(10, 6);
    expect(data.totalUses).toBe(1);
    expect(data.couponsAdded).toBe(1);
    expect(data.paid).toBe(140);
    expect(data.face).toBe(150);
    expect(data.boughtFace).toBe(150);
    expect(data.discount).toBeCloseTo(1 - 140 / 150, 6);
  });
});

describe("wrappedYear one-time item count", () => {
  const oneTime = (over: Partial<WrappedCoupon> & { id: number }): WrappedCoupon =>
    coupon({ is_one_time: true, ...over });

  it("counts a one-time coupon used this year as an item, with no money", () => {
    const coupons = [oneTime({ id: 81, value: 150, cost: 0, used_value: 150, status: "נוצל" })];
    const data = wrappedYear(coupons, [use(81, "2025-03-01T10:00:00Z", -150)], [], 2025);
    expect(data.oneTimeCount).toBe(1);
    expect(data.saved).toBe(0);
  });

  it("leaves a one-time coupon used in another year out of this year's count", () => {
    const coupons = [oneTime({ id: 82, value: 150, cost: 0, used_value: 150, status: "נוצל" })];
    const data = wrappedYear(coupons, [use(82, "2024-03-01T10:00:00Z", -150)], [], 2025);
    expect(data.oneTimeCount).toBe(0);
  });

  it("leaves an unused one-time coupon out of the count", () => {
    const coupons = [oneTime({ id: 83, value: 150, cost: 0, used_value: 0, status: "פעיל" })];
    expect(wrappedYear(coupons, [], [], 2025).oneTimeCount).toBe(0);
  });
});
