import { describe, expect, it, vi } from "vitest";

vi.mock("react-native", () => ({
  Linking: { openURL: vi.fn() },
  Platform: { OS: "ios" },
}));

import { getRedeemTarget, WOLT_REDEEM_URL } from "./voucherRedeem";

describe("getRedeemTarget", () => {
  it("returns the Wolt redeem-code link for Wolt in any spelling", () => {
    for (const name of ["Wolt", "wolt", " WOLT ", "וולט"]) {
      expect(getRedeemTarget(name)).toEqual({ url: WOLT_REDEEM_URL, brand: "Wolt" });
    }
  });

  it("is a wolt.com universal-link path Wolt's AASA lists", () => {
    expect(WOLT_REDEEM_URL).toMatch(/^https:\/\/wolt\.com\/[a-z]{2}\/me\/redeem-code$/);
  });

  it("returns null for other companies and empty input", () => {
    expect(getRedeemTarget("XTRA")).toBeNull();
    expect(getRedeemTarget("Wolt Market")).toBeNull();
    expect(getRedeemTarget(null)).toBeNull();
    expect(getRedeemTarget("")).toBeNull();
  });
});
