import { describe, expect, it } from "vitest";
import { formatCouponCount, formatExpiredCouponCount } from "./hebrewCount";

describe("Hebrew coupon count", () => {
  it("uses the singular for one", () => {
    expect(formatCouponCount(1)).toBe("קופון אחד");
    expect(formatExpiredCouponCount(1)).toBe("קופון אחד פג");
  });

  it("uses the plural otherwise, including zero", () => {
    expect(formatCouponCount(0)).toBe("0 קופונים");
    expect(formatCouponCount(2)).toBe("2 קופונים");
    expect(formatCouponCount(11)).toBe("11 קופונים");
    expect(formatExpiredCouponCount(0)).toBe("0 קופונים פגו");
    expect(formatExpiredCouponCount(2)).toBe("2 קופונים פגו");
    expect(formatExpiredCouponCount(11)).toBe("11 קופונים פגו");
  });
});
