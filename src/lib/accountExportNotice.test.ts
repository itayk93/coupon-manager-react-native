import fs from "node:fs";
import { describe, expect, it } from "vitest";

const screen = fs.readFileSync("src/screens/settings/SettingsScreen.tsx", "utf8");
const hook = fs.readFileSync("src/hooks/useConsent.ts", "utf8");

const handler = () => {
  const start = screen.indexOf("const handleExportData");
  return screen.slice(start, screen.indexOf("const handleDeleteAccount", start));
};

describe("the account export notice", () => {
  it("does not claim the file is being prepared before the export has started", () => {
    expect(handler()).not.toContain("notify.success");
  });

  it("still shows that the export is running, and still reports a failure", () => {
    expect(screen).toContain("מכין קובץ…");
    expect(hook).toContain("שגיאה בהורדת המידע");
  });
});
