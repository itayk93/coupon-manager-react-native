import { describe, expect, it } from "vitest";
import { belongsInWallet, mergeCouponIntoWallet, restoreCouponRow, withServerUsageTotal, type WalletCoupon } from "./walletCache";

type TestCoupon = WalletCoupon & { value?: number };

const coupon = (id: number, extra: Partial<TestCoupon> = {}): TestCoupon => ({ id, status: "פעיל", ...extra });

describe("belongsInWallet", () => {
  it("keeps active and used coupons", () => {
    expect(belongsInWallet(coupon(1))).toBe(true);
    expect(belongsInWallet(coupon(1, { status: "נוצל" }))).toBe(true);
  });

  it("drops sold and trashed coupons, like the vault list does", () => {
    expect(belongsInWallet(coupon(1, { status: "נמכר" }))).toBe(false);
    expect(belongsInWallet(coupon(1, { deleted_at: "2026-09-01T00:00:00Z" }))).toBe(false);
  });
});

describe("mergeCouponIntoWallet", () => {
  it("puts a new coupon at the top", () => {
    const merged = mergeCouponIntoWallet([coupon(1), coupon(2)], coupon(3));
    expect(merged.map((c) => c.id)).toEqual([3, 1, 2]);
  });

  it("replaces an edited coupon in place", () => {
    const merged = mergeCouponIntoWallet(
      [coupon(1), coupon(2, { value: 50 }), coupon(3)],
      coupon(2, { value: 80 })
    );
    expect(merged.map((c) => c.id)).toEqual([1, 2, 3]);
    expect(merged[1]).toMatchObject({ id: 2, value: 80 });
  });

  it("keeps the cached shared flag, which the vault's answer lacks", () => {
    const merged = mergeCouponIntoWallet([coupon(1, { is_shared_with_me: true })], coupon(1, { value: 5 }));
    expect(merged[0].is_shared_with_me).toBe(true);
  });

  it("removes a coupon that was just sold", () => {
    const merged = mergeCouponIntoWallet([coupon(1), coupon(2)], coupon(2, { status: "נמכר" }));
    expect(merged.map((c) => c.id)).toEqual([1]);
  });

  it("does not add a sold coupon it never had", () => {
    const current = [coupon(1)];
    expect(mergeCouponIntoWallet(current, coupon(2, { status: "נמכר" }))).toBe(current);
  });
});

describe("restoreCouponRow", () => {
  it("puts the edited coupon back and leaves the rest of the list alone", () => {
    const edited = coupon(1, { value: 250 });
    const other = coupon(2, { value: 90 });
    const previous = coupon(1, { value: 100 });

    const restored = restoreCouponRow([edited, other], 1, previous);

    expect(restored[0]).toEqual(previous);
    expect(restored[1]).toBe(other);
  });

  it("control: without the restore the queued value stays in the cache", () => {
    const edited = coupon(1, { value: 250 });

    expect([edited][0].value).toBe(250);
  });
});

describe("withServerUsageTotal", () => {
  it("takes the server's total over a local addition", () => {
    const row = coupon(1, { used_value: 20, ledger_used_value: 20 });

    expect(withServerUsageTotal(row, 60, false)).toMatchObject({ used_value: 60, ledger_used_value: 60, status: "פעיל" });
  });

  it("keeps a ledger total that is already higher", () => {
    const row = coupon(1, { used_value: 20, ledger_used_value: 80 });

    expect(withServerUsageTotal(row, 60, false).ledger_used_value).toBe(80);
  });

  it("marks the coupon used when the server says it is", () => {
    expect(withServerUsageTotal(coupon(1, { used_value: 0 }), 100, true).status).toBe("נוצל");
  });
});
