import { describe, expect, it } from "vitest";
import { startOfWeek, weeklyQuests } from "./weeklyQuests";
import type { DecryptedCoupon } from "@/types/coupon";

const NOW = new Date("2026-12-02T12:00:00"); // a Wednesday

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

describe("startOfWeek", () => {
  it("returns Sunday 00:00 of the same week", () => {
    const s = startOfWeek(NOW);
    expect(s.getDay()).toBe(0);
    expect(s.getHours()).toBe(0);
    expect(s.getDate()).toBe(29); // Sunday Nov 29
  });
});

describe("weeklyQuests", () => {
  it("organize counts coupons added this week only", () => {
    const coupons = [
      coupon({ id: 1, date_added: "2026-11-30T10:00:00" }),
      coupon({ id: 2, date_added: "2026-12-01T10:00:00" }),
      coupon({ id: 3, date_added: "2026-11-20T10:00:00" }), // last week
    ];
    const quests = weeklyQuests(coupons, {}, NOW);
    const organize = quests.find((q) => q.key === "organize")!;
    expect(organize.progress).toBe(2);
    expect(organize.done).toBe(false);
  });

  it("first_saving completes on any usage this week", () => {
    const sunday = startOfWeek(NOW).getTime();
    const quests = weeklyQuests([], { 7: sunday + 1000 }, NOW);
    expect(quests.find((q) => q.key === "first_saving")!.done).toBe(true);
    const before = weeklyQuests([], { 7: sunday - 1000 }, NOW);
    expect(before.find((q) => q.key === "first_saving")!.done).toBe(false);
  });

  it("rescue requires a use this week on a coupon expiring within 14 days", () => {
    const sunday = startOfWeek(NOW).getTime();
    const expiring = coupon({ id: 5, expiration: "2026-12-10" }); // 8 days out
    const calm = coupon({ id: 6, expiration: "2027-06-01" });
    const rescued = weeklyQuests([expiring], { 5: sunday + 1000 }, NOW);
    expect(rescued.find((q) => q.key === "rescue")!.done).toBe(true);
    const notRescue = weeklyQuests([calm], { 6: sunday + 1000 }, NOW);
    expect(notRescue.find((q) => q.key === "rescue")!.done).toBe(false);
  });
});
