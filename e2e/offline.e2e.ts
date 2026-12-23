import { expect, test } from "@playwright/test";
import { attachErrorTracker, setConnection, setupCouponBackend, signInViaUi } from "./helpers";

test("the wallet opens without a connection, and what is done there is saved when it returns", async ({ page }) => {
  const backend = await setupCouponBackend(page);
  const { errors } = attachErrorTracker(page);
  await signInViaUi(page);
  const target = backend.coupons.find((c) => c.company === "BuyMe" && c.status === "פעיל")!;
  const usedBefore = Number(target.used_value || 0);

  // An expired session and no network: the case that used to end at the login screen.
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage).filter((k) => k.endsWith("-auth-token"))) {
      const session = JSON.parse(localStorage.getItem(key)!);
      localStorage.setItem(key, JSON.stringify({ ...session, expires_at: 1_000, expires_in: 0 }));
    }
  });
  await setConnection(page, backend, false);
  const start = Date.now();
  await page.goto(`/coupons/${target.public_id}`);
  await expect(page.getByText(target.code).first()).toBeVisible({ timeout: 10_000 });
  console.log(`offline cold start: ${Date.now() - start}ms`);
  await expect(page.getByText(/אין חיבור/)).toBeVisible();

  await page.getByRole("button", { name: "דיווח על שימוש בקופון" }).click();
  await page.getByPlaceholder("0.00").fill("12");
  await page.getByText("רשום שימוש ועדכן יתרה").click();
  await expect(page.getByText(/פעולה אחת נשמרה בטלפון/)).toBeVisible();

  // Add a coupon too, then close and open the app again, still offline.
  await page.goto("/coupons/add");
  await page.getByText("בחר חברה מרשימה...").click();
  await page.getByText("BuyMe").last().click();
  await page.getByPlaceholder("קוד הקופון...").fill("E2E-OFFLINE-1");
  await page.getByPlaceholder("0.00").first().fill("90");
  await page.getByText("הוסף קופון לארנק").click();
  await expect(page.getByText(/2 פעולות נשמרו בטלפון/)).toBeVisible();
  await page.goto("/coupons");
  await page.getByPlaceholder("חיפוש לפי חברה, תיאור או מספר קופון").fill("E2E-OFFLINE-1");
  await expect(page.getByText("E2E-OFFLINE-1").first()).toBeVisible();
  // One notice about the connection, not one per layer.
  await expect(page.getByText(/אין חיבור|מצב אופליין|נשמרו בטלפון/)).toHaveCount(1);
  await page.screenshot({ path: ".expo/offline-wallet.png" });
  expect(backend.usageCalls).toHaveLength(0);

  await setConnection(page, backend, true);
  await expect.poll(() => backend.coupons.filter((c) => c.code === "E2E-OFFLINE-1").length, { timeout: 40_000 }).toBe(1);
  await expect.poll(() => backend.usageCalls.length).toBe(1);
  expect(target.used_value).toBe(usedBefore + 12);
  await expect(page.getByText(/אין חיבור|שומר בחשבון/)).toHaveCount(0);

  // Opening it again must not send anything a second time.
  await page.reload();
  await expect(page.getByText("BuyMe").first()).toBeVisible({ timeout: 15_000 });
  expect(backend.usageCalls).toHaveLength(1);
  expect(backend.coupons.filter((c) => c.code === "E2E-OFFLINE-1")).toHaveLength(1);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("offline:pending")))).toEqual([]);
  expect(errors.filter((e) => !/Failed to load|ERR_|Failed to fetch|fetch/i.test(e))).toEqual([]);
});
