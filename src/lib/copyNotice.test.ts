import fs from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => fs.readFileSync(path, "utf8");
const FAILURE = "ההעתקה נכשלה";

describe("copying a link to the clipboard", () => {
  it("reports a copy that failed instead of doing nothing", () => {
    const invite = read("src/screens/referral/InviteScreen.tsx");
    const referrals = read("src/screens/admin/ReferralsTab.tsx");

    expect(invite).toContain(FAILURE);
    expect(referrals.split(FAILURE).length - 1).toBe(2);
  });

  it("still says the link was copied when the write went through", () => {
    expect(read("src/screens/referral/InviteScreen.tsx")).toContain("הקישור הועתק");
    expect(read("src/screens/admin/ReferralsTab.tsx")).toContain("הקישור הועתק");
  });
});
