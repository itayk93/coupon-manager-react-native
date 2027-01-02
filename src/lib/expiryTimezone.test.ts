// A device west of UTC is the case that broke this: it reads a stored day as the day before, and
// its own date is still yesterday while Israel has moved on.
process.env.TZ = "America/New_York";

import { describe, expect, it } from "vitest";
import { daysUntil } from "./formatDate";
import { daysUntilExpiry } from "./expiryDays";
import { isCouponExpired } from "./couponTotals";
import { expiringWidgetCoupons } from "./widgetExpiry";
import type { DecryptedCoupon } from "@/types/coupon";

// 00:30 on 29 December in Israel: the device in New York is still on the 28th.
const JUST_AFTER_ISRAEL_MIDNIGHT = new Date("2026-12-29T00:30:00+02:00");

const coupon = (expiration: string) =>
  ({ id: 1, value: 100, used_value: 0, status: "פעיל", expiration } as unknown as DecryptedCoupon);

describe("the days left on a coupon", () => {
  it("counts the day the coupon expires as today, whatever the device's date is", () => {
    expect(JUST_AFTER_ISRAEL_MIDNIGHT.getDate()).toBe(28); // the device is a day behind

    expect(daysUntil("2026-12-29", JUST_AFTER_ISRAEL_MIDNIGHT)).toBe(0);
    expect(daysUntilExpiry("2026-12-29", JUST_AFTER_ISRAEL_MIDNIGHT)).toBe(0);
  });

  it("does not read a coupon that expires today as already expired", () => {
    expect(isCouponExpired(coupon("2026-12-29"), JUST_AFTER_ISRAEL_MIDNIGHT)).toBe(false);
  });

  it("still expires it the day after", () => {
    expect(daysUntil("2026-12-28", JUST_AFTER_ISRAEL_MIDNIGHT)).toBe(-1);
    expect(isCouponExpired(coupon("2026-12-28"), JUST_AFTER_ISRAEL_MIDNIGHT)).toBe(true);
  });

  it("agrees with itself a month out, across a device date that lags", () => {
    expect(daysUntil("2027-01-05", JUST_AFTER_ISRAEL_MIDNIGHT)).toBe(7);
    expect(daysUntilExpiry("2027-01-05", JUST_AFTER_ISRAEL_MIDNIGHT)).toBe(7);
  });
});

describe("the widget's day count", () => {
  it("agrees with the wallet: a voucher valid through today has no days left", () => {
    const out = expiringWidgetCoupons([{ id: 1, expiration: "2026-12-29" }], JUST_AFTER_ISRAEL_MIDNIGHT);

    expect(out).toHaveLength(1);
    expect(out[0].days).toBe(0);
  });

  it("keeps a timestamp voucher's own time", () => {
    const out = expiringWidgetCoupons(
      [{ id: 1, expiration: "2026-12-29T10:00:00+02:00" }],
      JUST_AFTER_ISRAEL_MIDNIGHT,
    );

    expect(out).toHaveLength(1);
    expect(out[0].days).toBe(0);
  });
});
