import { describe, expect, it } from "vitest";
import {
  giftValueUsed,
  isExplicitGiftCoupon,
  isGiftCoupon,
  isMissingCostCoupon,
  isOneTimeItem,
  isReceivedCoupon,
  oneTimeUsedAt,
  receivedGiftValue,
  monthlySavingsBreakdown,
  realizedSavings,
  savingsByMonth,
  spendEvents,
  totalRealizedSavings,
} from "./couponSavings";

const bought = { id: 1, value: 100, cost: 80, used_value: 50, date_added: "2026-01-10T10:00:00" };

describe("realizedSavings", () => {
  it("counts only the spent part: ₪100 bought for ₪80, half used, saved ₪10", () => {
    expect(realizedSavings(bought)).toBe(10);
  });

  it("never counts more than the face value as spent", () => {
    expect(realizedSavings({ value: 100, cost: 80, used_value: 250 })).toBe(20);
  });

  it("treats a coupon that cost nothing as a gift, not a saving", () => {
    const gift = { value: 200, cost: 0, used_value: 150 };
    expect(isGiftCoupon(gift)).toBe(true);
    expect(realizedSavings(gift)).toBe(0);
    expect(giftValueUsed(gift)).toBe(150);
    expect(giftValueUsed(bought)).toBe(0);
  });

  it("never goes negative for a coupon bought above face value", () => {
    expect(totalRealizedSavings([{ value: 100, cost: 120, used_value: 100 }, bought])).toBe(10);
  });
});

describe("spendEvents", () => {
  const usage = (timestamp: string, used_amount: number, details = "שימוש") => ({
    coupon_id: 1, timestamp, used_amount, details, action: null,
  });

  it("dates spending by the usage rows, capped at used_value", () => {
    const events = spendEvents(bought, [usage("2026-03-05", 30), usage("2026-04-05", 40)], []);
    expect(events.map((e) => [new Date(e.at).getMonth(), e.amount])).toEqual([[2, 30], [3, 20]]);
  });

  it("skips the hidden Multipass audit rows and dates unrecorded spending to the add date", () => {
    const events = spendEvents(bought, [usage("2026-03-05", 20, "עדכון אוטומטי via Multipass daily flow")], []);
    expect(events).toEqual([{ at: Date.parse(bought.date_added), amount: 50, recorded: false }]);
  });

  it("ignores loadings in the transaction table", () => {
    const tx = { coupon_id: 1, transaction_date: "2026-02-01", usage_amount: 0, recharge_amount: 100, location: null, source: "x" };
    expect(spendEvents(bought, [], [tx])).toEqual([{ at: Date.parse(bought.date_added), amount: 50, recorded: false }]);
  });
});

describe("savingsByMonth", () => {
  it("puts each month's saving where the money was spent (YYYY-MM Israel), and leaves gifts out", () => {
    const gift = { id: 2, value: 100, cost: 0, used_value: 100, date_added: "2026-03-01T10:00:00" };
    const months = savingsByMonth(
      [bought, gift],
      [{ coupon_id: 1, timestamp: "2026-03-05T12:00:00", used_amount: 50, details: "x", action: null }],
      []
    );
    expect(months).toEqual({ "2026-03": 10 });
  });

  it("uses Asia/Jerusalem boundaries so 22:30 UTC on Nov 30 belongs to December", () => {
    const c = { id: 10, value: 100, cost: 80, used_value: 100, date_added: "2026-11-01T10:00:00Z" };
    const months = savingsByMonth(
      [c],
      [{ coupon_id: 10, timestamp: "2026-11-30T22:30:00Z", used_amount: 100, details: "שימוש", action: null }],
      []
    );
    expect(months).toEqual({ "2026-12": 20 });
  });

  it("invariant: sum of all months equals totalRealizedSavings", () => {
    const c1 = { id: 1, value: 200, cost: 150, used_value: 120, date_added: "2026-05-01T10:00:00Z" };
    const c2 = { id: 2, value: 100, cost: 70, used_value: 100, date_added: "2026-06-01T10:00:00Z" };
    const c3 = { id: 3, value: 100, cost: 0, used_value: 50, date_added: "2026-06-01T10:00:00Z" };
    const coupons = [c1, c2, c3];
    const months = savingsByMonth(
      coupons,
      [{ coupon_id: 1, timestamp: "2026-05-10T10:00:00Z", used_amount: 40, details: "שימוש", action: null }],
      []
    );
    const sum = Object.values(months).reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(totalRealizedSavings(coupons), 6);
  });
});

describe("monthlySavingsBreakdown", () => {
  it("distinguishes explicit gift (cost=0) from missing cost (cost=null) and tracks one-time + top company", () => {
    const gift = { id: 1, company: "מתנה", value: 100, cost: 0, used_value: 60, date_added: "2026-11-01T10:00:00Z" };
    const missing = { id: 2, company: "ללא עלות", value: 100, cost: null, used_value: 40, date_added: "2026-11-02T10:00:00Z" };
    const oneTime = { id: 3, company: "חד פעמי", value: 0, cost: null, used_value: 0, is_one_time: true, status: "נוצל", date_added: "2026-11-03T10:00:00Z" };
    const b1 = { id: 4, company: "רמי לוי", value: 200, cost: 160, used_value: 100, date_added: "2026-11-04T10:00:00Z", expiration: "2026-11-12" };

    expect(isExplicitGiftCoupon(gift)).toBe(true);
    expect(isMissingCostCoupon(gift)).toBe(false);
    expect(isMissingCostCoupon(missing)).toBe(true);

    const breakdown = monthlySavingsBreakdown(
      [gift, missing, oneTime, b1],
      [{ coupon_id: 4, timestamp: "2026-11-10T10:00:00Z", used_amount: 100, details: "שימוש", action: null }],
      []
    );
    const nov = breakdown["2026-11"];
    expect(nov.saved).toBeCloseTo(20, 6);
    expect(nov.giftsUsed).toBe(60);
    expect(nov.missingCostCount).toBe(1);
    expect(nov.missingCostValue).toBe(40);
    expect(nov.oneTimeCount).toBe(1);
    expect(nov.rescuedCount).toBe(1);
    expect(nov.topCompany).toBe("רמי לוי");
  });
});

describe("monthlySavingsBreakdown top coupon", () => {
  it("reports one coupon, not a company's total, when a company has several", () => {
    const first = { id: 11, company: "רמי לוי", value: 100, cost: 80, used_value: 50, date_added: "2026-05-01T10:00:00" };
    const second = { id: 12, company: "רמי לוי", value: 200, cost: 100, used_value: 200, date_added: "2026-05-01T10:00:00" };
    const usage = [
      { coupon_id: 11, timestamp: "2026-05-05T10:00:00", used_amount: 50, details: "x", action: null },
      { coupon_id: 12, timestamp: "2026-05-06T10:00:00", used_amount: 200, details: "x", action: null },
    ];
    const may = monthlySavingsBreakdown([first, second], usage, [])["2026-05"];
    expect(may.saved).toBe(110);
    expect(may.topCouponSaved).toBe(100);
    expect(may.topCouponName).toBe("רמי לוי");
  });
});

describe("monthlySavingsBreakdown one-time coupons", () => {
  it("dates a used one-time coupon by when it was used, not when it was added", () => {
    const oneTime = { id: 21, company: "רמי לוי", value: 100, cost: 90, used_value: 100, date_added: "2026-01-10T10:00:00", is_one_time: true, status: "נוצל" };
    const usage = [{ coupon_id: 21, timestamp: "2026-03-05T10:00:00", used_amount: 100, details: "x", action: null }];
    const months = monthlySavingsBreakdown([oneTime], usage, []);
    expect(months["2026-03"]?.oneTimeCount).toBe(1);
    expect(months["2026-01"]).toBeUndefined();
  });

  it("still falls back to the add date when no usage was recorded", () => {
    const oneTime = { id: 22, company: "רמי לוי", value: 100, cost: 90, used_value: 100, date_added: "2026-01-10T10:00:00", is_one_time: true, status: "נוצל" };
    const months = monthlySavingsBreakdown([oneTime], [], []);
    expect(months["2026-01"]?.oneTimeCount).toBe(1);
  });
});

describe("monthlySavingsBreakdown one-time coupons and hidden rows", () => {
  it("does not let a hidden audit row pick the month of a one-time coupon", () => {
    const oneTime = { id: 31, company: "רמי לוי", value: 100, cost: 90, used_value: 100, date_added: "2026-01-10T10:00:00", is_one_time: true, status: "נוצל" };
    const usage = [
      { coupon_id: 31, timestamp: "2026-03-05T10:00:00", used_amount: 100, details: "שימוש", action: null },
      { coupon_id: 31, timestamp: "2026-05-01T10:00:00", used_amount: 0, details: "עדכון אוטומטי via Multipass daily flow", action: null },
    ];
    const months = monthlySavingsBreakdown([oneTime], usage, []);
    expect(months["2026-03"]?.oneTimeCount).toBe(1);
    expect(months["2026-05"]).toBeUndefined();
  });
});

describe("monthlySavingsBreakdown company grouping", () => {
  it("counts one brand once across its spellings", () => {
    const a = { id: 41, company: "גוד פארם", value: 100, cost: 80, used_value: 100, date_added: "2026-05-01T10:00:00" };
    const b = { id: 42, company: "GoodPharm", value: 100, cost: 80, used_value: 100, date_added: "2026-05-01T10:00:00" };
    const usage = [
      { coupon_id: 41, timestamp: "2026-05-05T10:00:00", used_amount: 100, details: "x", action: null },
      { coupon_id: 42, timestamp: "2026-05-06T10:00:00", used_amount: 100, details: "x", action: null },
    ];
    const may = monthlySavingsBreakdown([a, b], usage, [])["2026-05"];
    expect(may.saved).toBe(40);
    expect(may.topCompanySaved).toBe(40);
    expect(may.topCompany).toBe("גוד פארם");
  });
});

describe("one-time coupons: an item, not savings", () => {
  const item = {
    id: 51, company: "שופרסל", value: 150, cost: 0, used_value: 150,
    date_added: "2026-04-01T10:00:00Z", is_one_time: true, status: "נוצל",
  };
  const purchase = {
    id: 52, company: "שופרסל", value: 150, cost: 140, used_value: 150,
    date_added: "2026-04-02T10:00:00Z", is_one_time: true, status: "נוצל",
  };
  const ordinary = {
    id: 53, company: "רמי לוי", value: 100, cost: 80, used_value: 100,
    date_added: "2026-04-03T10:00:00Z",
  };
  const used = (coupon_id: number, timestamp: string, used_amount: number) => ({
    coupon_id, timestamp, used_amount, details: "שימוש", action: null,
  });

  it("a one-time coupon with no cost adds nothing to savings but shows in the item count", () => {
    expect(isOneTimeItem(item)).toBe(true);
    expect(realizedSavings(item)).toBe(0);
    expect(totalRealizedSavings([item])).toBe(0);
    expect(savingsByMonth([item], [], [])).toEqual({});

    const april = monthlySavingsBreakdown([item], [], [])["2026-04"];
    expect(april.saved).toBe(0);
    expect(april.giftsUsed).toBe(0);
    expect(april.oneTimeCount).toBe(1);
  });

  it("a one-time coupon with a real cost counts as money", () => {
    expect(isOneTimeItem(purchase)).toBe(false);
    expect(realizedSavings(purchase)).toBe(10);
    expect(totalRealizedSavings([purchase])).toBe(10);

    const usage = [used(52, "2026-04-09T10:00:00", 150)];
    expect(savingsByMonth([purchase], usage, [])["2026-04"]).toBeCloseTo(10, 6);
    const april = monthlySavingsBreakdown([purchase], usage, [])["2026-04"];
    expect(april.saved).toBeCloseTo(10, 6);
    // Still one item in the count: it is a one-time coupon, and the count carries no money.
    expect(april.oneTimeCount).toBe(1);
  });

  it("an ordinary coupon is unaffected", () => {
    expect(isOneTimeItem(ordinary)).toBe(false);
    expect(realizedSavings(ordinary)).toBe(20);
    const april = monthlySavingsBreakdown([ordinary], [used(53, "2026-04-10T10:00:00", 100)], [])["2026-04"];
    expect(april.saved).toBe(20);
    expect(april.oneTimeCount).toBe(0);
    expect(april.usageCount).toBe(1);
  });
});

describe("receivedGiftValue", () => {
  it("sums a gift's face value and leaves a one-time item out of the money", () => {
    const gift = { value: 200, cost: 0 };
    const item = { value: 150, cost: 0, is_one_time: true };
    const purchase = { value: 150, cost: 140, is_one_time: true };
    expect(receivedGiftValue(gift)).toBe(200);
    expect(receivedGiftValue(item)).toBe(0);
    expect(receivedGiftValue(purchase)).toBe(0);
    // The item stays in the gift list either way: it is shown, just not summed.
    expect(isReceivedCoupon(gift)).toBe(true);
    expect(isReceivedCoupon(item)).toBe(true);
    expect(isReceivedCoupon(purchase)).toBe(false);
  });
});

describe("oneTimeUsedAt", () => {
  const coupon = { date_added: "2026-01-10T10:00:00Z" };
  const used = (timestamp: string) => ({
    coupon_id: 1, timestamp, used_amount: 100, details: "שימוש", action: null,
  });

  it("dates a one-time coupon by its own rows and falls back to the add date", () => {
    expect(oneTimeUsedAt(coupon, [], [])).toBe(Date.parse(coupon.date_added));
    expect(oneTimeUsedAt(coupon, [used("2026-03-05T10:00:00Z")], [])).toBe(Date.parse("2026-03-05T10:00:00Z"));
    expect(oneTimeUsedAt({ date_added: "not-a-date" }, [], [])).toBeNull();
  });

  it("ignores hidden audit rows, so they cannot pick the month", () => {
    const hidden = { coupon_id: 1, timestamp: "2026-05-01T10:00:00Z", used_amount: 0, details: "עדכון אוטומטי via Multipass daily flow", action: null };
    expect(oneTimeUsedAt(coupon, [hidden], [])).toBe(Date.parse(coupon.date_added));
  });
});
