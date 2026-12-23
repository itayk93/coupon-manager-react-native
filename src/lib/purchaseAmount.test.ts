import { describe, expect, it } from "vitest";
import { parsePurchaseAmount } from "./purchaseAmount";

describe("parsePurchaseAmount", () => {
  it("accepts whole numbers and up to two decimals with dot or comma", () => {
    expect(parsePurchaseAmount("10")).toEqual({ kind: "valid", value: 10 });
    expect(parsePurchaseAmount("1.25")).toEqual({ kind: "valid", value: 1.25 });
    expect(parsePurchaseAmount("1,25")).toEqual({ kind: "valid", value: 1.25 });
  });

  it("treats blank and zero as unused rows", () => {
    expect(parsePurchaseAmount("")).toEqual({ kind: "empty" });
    expect(parsePurchaseAmount("   ")).toEqual({ kind: "empty" });
    expect(parsePurchaseAmount("0")).toEqual({ kind: "empty" });
    expect(parsePurchaseAmount("0.00")).toEqual({ kind: "empty" });
  });

  it("rejects malformed, negative, exponential and sub-cent values", () => {
    expect(parsePurchaseAmount("1.2.3").kind).toBe("invalid");
    expect(parsePurchaseAmount("-1").kind).toBe("invalid");
    expect(parsePurchaseAmount("1e2").kind).toBe("invalid");
    expect(parsePurchaseAmount("0.001").kind).toBe("invalid");
  });
});
