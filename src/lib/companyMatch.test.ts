import { describe, expect, it } from "vitest";
import { matchCompanyName } from "./companyMatch";

describe("matchCompanyName", () => {
  it("maps Hebrew GoodPharm variants to the canonical English company", () => {
    const known = ["BuyMe", "GoodPharm", "Wolt"];
    expect(matchCompanyName("גוד פארם", known)).toBe("GoodPharm");
    expect(matchCompanyName("גוד-פארם", known)).toBe("GoodPharm");
    expect(matchCompanyName("goodpharm", known)).toBe("GoodPharm");
  });

  it("maps Hebrew aliases to XTRA and Mishloha", () => {
    const known = ["XTRA", "משלוחה", "Wolt"];
    expect(matchCompanyName("אקסטרה", known)).toBe("XTRA");
    expect(matchCompanyName("משלוחה-ארצי", known)).toBe("משלוחה");
  });
});

describe("which stored name wins", () => {
  it("takes the longest stored name that the detected one contains", () => {
    expect(matchCompanyName("Golf Kids Home", ["Golf", "Golf Kids"])).toBe("Golf Kids");
  });

  it("refuses to guess when what was detected is only part of several names", () => {
    expect(matchCompanyName("קפה", ["קפה גרג", "קפה לנדוור"])).toBeNull();
  });

  it("matches names that differ only in spacing", () => {
    expect(matchCompanyName("Super Pharm", ["SuperPharm"])).toBe("SuperPharm");
  });
});
