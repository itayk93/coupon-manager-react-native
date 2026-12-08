import { expect, test } from "@playwright/test";
import {
  assertNoHorizontalOverflow,
  attachErrorTracker,
  setupCouponBackend,
  signInViaUi,
} from "./helpers";

test.describe("UI audit & accessibility verification", () => {
  test("responsive nav avoids duplicate bars, settings leads with profile, and focus CSS is active", async ({
    page,
    isMobile,
  }) => {
    const tracker = attachErrorTracker(page);
    await setupCouponBackend(page);
    await signInViaUi(page);

    // Focus-visible accessibility rule is installed in document.head.
    await expect(page.locator("#kuponi-web-ui-css")).toHaveCount(1);

    // Responsive navigation renders a single nav bar for the active viewport.
    const navButtons = await page.getByRole("button", { name: "קופונים", exact: true }).count();
    if (isMobile) {
      expect(navButtons).toBe(1);
    } else {
      // Desktop uses SideNav without a duplicate BottomNav bar.
      expect(navButtons).toBe(1);
    }
    await assertNoHorizontalOverflow(page);

    // Settings screen places Profile card first and groups External Agents + AI.
    await page.getByRole("button", { name: "חשבון" }).click();
    await expect(page.getByText("טסטר אוטומציה")).toBeVisible();
    await expect(page.getByText("סוכנים חיצוניים ו-AI")).toBeVisible();
    await assertNoHorizontalOverflow(page);

    const profileBox = await page.getByText("טסטר אוטומציה").boundingBox();
    const prefsBox = await page.getByText("העדפות תצוגה").boundingBox();
    expect(profileBox).not.toBeNull();
    expect(prefsBox).not.toBeNull();
    expect(profileBox!.y).toBeLessThan(prefsBox!.y);

    // Sub-screens render back navigation cleanly without crashing.
    await page.getByRole("button", { name: "נמחקו לאחרונה" }).click();
    await expect(page.getByText("הפח ריק")).toBeVisible();
    await expect(page.getByRole("button", { name: "חזרה" })).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await page.getByRole("button", { name: "חזרה" }).click();
    await expect(page.getByText("טסטר אוטומציה")).toBeVisible();

    // Statistics screen loads cleanly without empty-state crashes.
    await page.getByRole("button", { name: "סטטיסטיקה" }).click();
    await expect(page.getByText("על מה חסכת")).toBeVisible();
    await assertNoHorizontalOverflow(page);

    expect(tracker.errors).toEqual([]);
  });
});
