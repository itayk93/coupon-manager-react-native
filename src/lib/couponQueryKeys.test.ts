import { describe, expect, it } from "vitest";
import { couponDetailKey } from "@/lib/couponQueryKeys";

describe("a coupon detail is cached per account", () => {
  it("gives two accounts on one device different entries for the same coupon", () => {
    expect(couponDetailKey("cpn_abc", 7)).not.toEqual(couponDetailKey("cpn_abc", 9));
  });

  it("still names the coupon at index 1, which is where invalidation looks", () => {
    const key = couponDetailKey("cpn_abc", 7);
    expect(key[0]).toBe("coupon");
    expect(key[1]).toBe("cpn_abc");
  });

  it("keeps a signed-out detail out of the signed-in accounts' entries", () => {
    expect(couponDetailKey("cpn_abc", undefined)).not.toEqual(couponDetailKey("cpn_abc", 7));
  });
});
