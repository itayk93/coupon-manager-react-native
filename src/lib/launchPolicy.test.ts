import { describe, expect, it } from "vitest";
import { rememberWebLaunch, shouldShowLaunch, WEB_LAUNCH_SEEN_KEY } from "./launchPolicy";
const memory = () => { const values = new Map<string, string>(); return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } }; };
describe("web welcome launch policy", () => {
  it("shows only on first home opening and not after reload or a new tab", () => {
    const storage = memory(); expect(shouldShowLaunch("web", "/", storage)).toBe(true);
    rememberWebLaunch(storage); expect(storage.getItem(WEB_LAUNCH_SEEN_KEY)).toBe("1");
    expect(shouldShowLaunch("web", "/", storage)).toBe(false);
  });
  it.each(["/coupons/993", "/coupons/846", "/settings", "/login", "/privacy"])("never delays direct destination %s", path => {
    expect(shouldShowLaunch("web", path, memory())).toBe(false);
  });
  it("keeps native cold starts unchanged and skips share imports", () => {
    expect(shouldShowLaunch("ios", "/coupons/993", memory())).toBe(true);
    expect(shouldShowLaunch("android", "/", memory(), true)).toBe(false);
    expect(shouldShowLaunch("web", "/", memory(), true)).toBe(false);
  });
  it("does not trap or replay when storage is blocked", () => {
    const storage = { getItem: () => { throw Error("blocked"); }, setItem: () => { throw Error("blocked"); } };
    expect(shouldShowLaunch("web", "/", storage)).toBe(false);
    expect(() => rememberWebLaunch(storage)).not.toThrow();
  });
});
