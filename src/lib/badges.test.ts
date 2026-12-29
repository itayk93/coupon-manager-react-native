import { describe, expect, it } from "vitest";
import { badges, type BadgeUsageRow } from "./badges";
import type { DecryptedCoupon } from "@/types/coupon";

function coupon(over: Partial<DecryptedCoupon>): DecryptedCoupon {
  return {
    id: 1,
    company: "XTRA",
    code: "123",
    value: 100,
    cost: null,
    expiration: null,
    description: null,
    cvv: null,
    card_exp: null,
    date_added: null,
    buyme_coupon_url: null,
    strauss_coupon_url: null,
    xgiftcard_coupon_url: null,
    xtra_coupon_url: null,
    ...over,
  } as DecryptedCoupon;
}

function use(couponId: number, iso: string): BadgeUsageRow {
  return { coupon_id: couponId, timestamp: Date.parse(iso) };
}

function get(list: ReturnType<typeof badges>, key: string) {
  return list.find((b) => b.key === key)!;
}

describe("badges", () => {
  it("first_rescue unlocks on a use within 14 days of expiry", () => {
    const coupons = [coupon({ id: 1, expiration: "2026-12-20" })];
    const usage = [use(1, "2026-12-10T10:00:00")];
    expect(get(badges(coupons, usage, {}), "first_rescue").unlocked).toBe(true);
  });

  it("first_rescue stays locked when the use is long before expiry", () => {
    const coupons = [coupon({ id: 1, expiration: "2027-06-20" })];
    const usage = [use(1, "2026-12-10T10:00:00")];
    expect(get(badges(coupons, usage, {}), "first_rescue").unlocked).toBe(false);
  });

  it("first_rescue stays locked when the use is after expiry", () => {
    const coupons = [coupon({ id: 1, expiration: "2026-12-05" })];
    const usage = [use(1, "2026-12-10T10:00:00")];
    expect(get(badges(coupons, usage, {}), "first_rescue").unlocked).toBe(false);
  });

  it("ten_uses unlocks at exactly ten ledger rows", () => {
    const usage = Array.from({ length: 10 }, (_, i) => use(1, `2026-11-0${(i % 9) + 1}T10:00:00`));
    expect(get(badges([], usage, {}), "ten_uses").unlocked).toBe(true);
    expect(get(badges([], usage.slice(0, 9), {}), "ten_uses").unlocked).toBe(false);
  });

  it("a month that adds up to 99.99999999999999 still counts as a hundred", () => {
    const floaty = { "2026-10": 30.9 + 33.3 + 35.8 };
    expect(get(badges([], [], floaty), "hundred_saved_month").unlocked).toBe(true);
    const floatyGold = { "2026-10": 100.1 + 99.9 + 100.00000000000001 };
    expect(get(badges([], [], floatyGold), "gold_month").unlocked).toBe(true);
  });

  it("hundred_saved_month and gold_month read the best month", () => {
    const byMonth = { "2026-10": 80, "2026-11": 320 };
    expect(get(badges([], [], byMonth), "hundred_saved_month").unlocked).toBe(true);
    expect(get(badges([], [], byMonth), "gold_month").unlocked).toBe(true);
    expect(get(badges([], [], { "2026-10": 99 }), "hundred_saved_month").unlocked).toBe(false);
    expect(get(badges([], [], {}), "gold_month").unlocked).toBe(false);
  });

  it("organized_10 unlocks when ten coupons share one Sunday-start week", () => {
    // Sunday 2026-11-29 through Saturday 2026-12-05 is one week.
    const days = ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"];
    const coupons = Array.from({ length: 10 }, (_, i) =>
      coupon({ id: i + 1, date_added: `${days[i % 5]}T10:00:00` })
    );
    expect(get(badges(coupons, [], {}), "organized_10").unlocked).toBe(true);
    const spread = coupons.map((c, i) => ({ ...c, date_added: `2026-11-0${(i % 9) + 1}T10:00:00` }));
    expect(get(badges(spread, [], {}), "organized_10").unlocked).toBe(false);
  });

  it("ignores coupons without a parseable date_added", () => {
    const coupons = Array.from({ length: 12 }, (_, i) => coupon({ id: i + 1, date_added: null }));
    expect(get(badges(coupons, [], {}), "organized_10").unlocked).toBe(false);
  });
});
