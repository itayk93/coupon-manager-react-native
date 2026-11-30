import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("iOS motion permission", () => {
  it("describes the coupon tilt effect in native and Expo configuration", () => {
    const message = "האפליקציה משתמשת בחיישני התנועה כדי להציג אפקט ברק בכרטיסי קופונים בעת הטיית המכשיר.";
    const config = JSON.parse(readFileSync("app.json", "utf8"));
    const nativePlist = readFileSync("ios/CouponMaster/Info.plist", "utf8");
    expect(config.expo.ios.infoPlist.NSMotionUsageDescription).toBe(message);
    expect(nativePlist).toContain(`<key>NSMotionUsageDescription</key>\n    <string>${message}</string>`);
  });
});
