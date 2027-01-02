import { describe, expect, it } from "vitest";
import type { DecryptedCoupon } from "@/types/coupon";
import { knownCompanyNames } from "./knownCompanies";

const row = (company: string) => ({ id: 1, company } as unknown as DecryptedCoupon);

describe("knownCompanyNames", () => {
  it("takes the admin companies and the names on the lists it is given", () => {
    const names = knownCompanyNames([{ name: "BuyMe" }], [[row("Strauss")], [row("Xtra")]]);

    expect(names.sort()).toEqual(["BuyMe", "Strauss", "Xtra"]);
  });

  it("ignores blank names", () => {
    expect(knownCompanyNames([{ name: "  " }], [[row(" ")]])).toEqual([]);
  });

  it("control: a list it is not given cannot contribute a spelling", () => {
    // The signed-in account's own lists.
    const mine = [[row("BUYME")]];
    // Another account's cached list, which the hook no longer passes.
    const theirs = [row("BuyMe")];

    const names = knownCompanyNames(undefined, mine);

    expect(names).toEqual(["BUYME"]);
    expect(names).not.toContain(theirs[0].company);
  });
});
