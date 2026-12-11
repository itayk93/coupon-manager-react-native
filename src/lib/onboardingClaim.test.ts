import { beforeEach, describe, expect, it, vi } from "vitest";

const storage = new Map<string, string>();
let failNextSet = false;

vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: vi.fn(async (key: string) => storage.get(key) ?? null),
    setItem: vi.fn(async (key: string, value: string) => {
      if (failNextSet) {
        failNextSet = false;
        throw new Error("Disk full");
      }
      storage.set(key, value);
    }),
    removeItem: vi.fn(async (key: string) => {
      storage.delete(key);
    }),
  },
}));

vi.mock("expo-router", () => ({
  useRouter: () => ({ replace: vi.fn() }),
  usePathname: () => "/",
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: null }),
}));

vi.mock("@/hooks/useCoupons", () => ({
  useAddCoupon: () => ({ mutateAsync: vi.fn() }),
}));

vi.mock("@/lib/notify", () => ({
  notify: { success: vi.fn(), error: vi.fn() },
}));

import {
  loadOnboardingCouponDrafts,
  saveOnboardingCouponDrafts,
  type CouponDraft,
} from "./couponDraft";
import { claimPendingOnboardingCoupons } from "@/hooks/usePendingOnboardingCoupon";

function makeDraft(id: string, company: string, code: string): CouponDraft {
  return {
    id,
    company,
    code,
    value: "100",
    cost: "80",
    expiration: "",
    description: "",
    cvv: "",
    cardExp: "",
    redemptionUrl: "",
    includeCardInfo: false,
    origin: "onboarding",
    status: "pending",
  };
}

describe("onboarding coupon persistence and recovery", () => {
  beforeEach(() => {
    storage.clear();
    failNextSet = false;
  });

  it("surfaces local persistence failure instead of swallowing it", async () => {
    failNextSet = true;
    await expect(
      saveOnboardingCouponDrafts([makeDraft("d1", "Fox", "111")]),
    ).rejects.toThrow("Disk full");
  });

  it("recovers from partial failure without duplicating already-saved items", async () => {
    await saveOnboardingCouponDrafts([
      makeDraft("d1", "Fox", "111"),
      makeDraft("d2", "Castro", "222"),
    ]);

    const addCoupon = vi
      .fn()
      .mockResolvedValueOnce({ public_id: "cpn_1" })
      .mockRejectedValueOnce(new Error("Network timeout"))
      .mockResolvedValueOnce({ public_id: "cpn_2" });

    // First attempt: item 1 succeeds, item 2 fails
    const first = await claimPendingOnboardingCoupons("user-1", addCoupon);
    expect(first).toEqual({
      total: 2,
      savedCount: 1,
      newlySavedCount: 1,
      failedCount: 1,
      singleSavedCouponId: "cpn_1",
    });

    const persisted = await loadOnboardingCouponDrafts();
    expect(persisted).toHaveLength(2);
    expect(persisted[0].status).toBe("saved");
    expect(persisted[0].savedCouponId).toBe("cpn_1");
    expect(persisted[1].status).toBe("failed");

    // Second attempt (reopen/recover): only item 2 is retried
    const second = await claimPendingOnboardingCoupons("user-1", addCoupon);
    expect(addCoupon).toHaveBeenCalledTimes(3);
    expect(second).toEqual({
      total: 2,
      savedCount: 2,
      newlySavedCount: 1,
      failedCount: 0,
      singleSavedCouponId: undefined,
    });

    // Queue is cleared after all items succeed
    expect(await loadOnboardingCouponDrafts()).toEqual([]);
  });

  it("returns singleSavedCouponId when one coupon is saved", async () => {
    await saveOnboardingCouponDrafts([makeDraft("d1", "Fox", "111")]);
    const addCoupon = vi.fn().mockResolvedValueOnce({ public_id: "cpn_only" });

    const res = await claimPendingOnboardingCoupons("user-1", addCoupon);
    expect(res).toEqual({
      total: 1,
      savedCount: 1,
      newlySavedCount: 1,
      failedCount: 0,
      singleSavedCouponId: "cpn_only",
    });
  });

  it("does not claim drafts bound to another account", async () => {
    await saveOnboardingCouponDrafts([
      { ...makeDraft("d1", "Fox", "111"), status: "failed", accountId: "user-1" },
    ]);
    const addCoupon = vi.fn();

    const res = await claimPendingOnboardingCoupons("user-2", addCoupon);
    expect(addCoupon).not.toHaveBeenCalled();
    expect(res?.total).toBe(0);
  });

  it("clears only the claiming account drafts and preserves other accounts and normal form drafts", async () => {
    const AsyncStorage = (await import("@react-native-async-storage/async-storage")).default;
    await AsyncStorage.setItem(
      "coupon_form_draft",
      JSON.stringify({ ...makeDraft("reg1", "Nike", "999"), origin: "coupon_form" }),
    );
    await saveOnboardingCouponDrafts([
      { ...makeDraft("d1", "Fox", "111"), status: "failed", accountId: "user-1" },
      { ...makeDraft("d2", "Castro", "222"), status: "pending", accountId: "user-2" },
    ]);

    const addCoupon = vi.fn().mockResolvedValueOnce({ public_id: "cpn_u2" });
    const res = await claimPendingOnboardingCoupons("user-2", addCoupon);

    expect(res).toEqual({
      total: 1,
      savedCount: 1,
      newlySavedCount: 1,
      failedCount: 0,
      singleSavedCouponId: "cpn_u2",
    });
    // user-1's failed draft is preserved
    const remaining = await loadOnboardingCouponDrafts();
    expect(remaining).toHaveLength(1);
    expect(remaining[0].accountId).toBe("user-1");
    // normal coupon_form_draft is preserved
    expect(await AsyncStorage.getItem("coupon_form_draft")).not.toBeNull();
  });

  it("returns null on empty queue without crashing", async () => {
    const addCoupon = vi.fn();
    const res = await claimPendingOnboardingCoupons("user-1", addCoupon);
    expect(res).toBeNull();
    expect(addCoupon).not.toHaveBeenCalled();
  });
});
