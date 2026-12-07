import { describe, expect, it } from "vitest";
import {
  OPTIONAL_SNOOZE_MS,
  compareVersions,
  evaluateGate,
  isSnoozed,
  parseManifest,
  parseSnooze,
} from "./appVersionGate";

const manifest = (over: Record<string, unknown> = {}) =>
  parseManifest({
    minVersion: "1.2.0",
    latestVersion: "1.4.0",
    iosUrl: "https://apps.apple.com/app/id1",
    androidUrl: "https://play.google.com/store/apps/details?id=x",
    ...over,
  });

describe("compareVersions", () => {
  it("compares numerically, not as text", () => {
    expect(compareVersions("1.10.0", "1.9.0")).toBe(1);
    expect(compareVersions("1.0", "1.0.0")).toBe(0);
    expect(compareVersions("0.9.9", "1.0.0")).toBe(-1);
  });
  it("returns null for versions it cannot read", () => {
    expect(compareVersions("1.0.0-beta", "1.0.0")).toBeNull();
    expect(compareVersions("", "1.0.0")).toBeNull();
  });
});

describe("parseManifest", () => {
  it("rejects junk and keeps only https store links", () => {
    expect(parseManifest(null)).toBeNull();
    expect(parseManifest({ minVersion: "x", latestVersion: "1.0.0" })).toBeNull();
    expect(manifest({ iosUrl: "http://example.com" })!.iosUrl).toBeNull();
    expect(manifest({ androidUrl: 5 })!.androidUrl).toBeNull();
  });
});

describe("evaluateGate", () => {
  it("is required below the minimum", () => {
    expect(evaluateGate("1.1.0", manifest(), "ios")).toBe("required");
  });
  it("is optional between minimum and latest", () => {
    expect(evaluateGate("1.3.0", manifest(), "android")).toBe("optional");
  });
  it("is none on the latest or newer", () => {
    expect(evaluateGate("1.4.0", manifest(), "ios")).toBe("none");
    expect(evaluateGate("2.0.0", manifest(), "ios")).toBe("none");
  });
  it("fails open with no manifest, no store link, an unreadable version or web", () => {
    expect(evaluateGate("1.0.0", null, "ios")).toBe("none");
    expect(evaluateGate("1.0.0", manifest({ iosUrl: null }), "ios")).toBe("none");
    expect(evaluateGate("dev", manifest(), "ios")).toBe("none");
    expect(evaluateGate("1.0.0", manifest(), "web")).toBe("none");
  });
});

describe("snooze", () => {
  const now = 1_000_000_000_000;
  it("stays quiet for the same version inside the window", () => {
    const s = parseSnooze(JSON.stringify({ version: "1.4.0", at: now - 1000 }));
    expect(isSnoozed(s, "1.4.0", now)).toBe(true);
    expect(isSnoozed(s, "1.4.0", now + OPTIONAL_SNOOZE_MS)).toBe(false);
  });
  it("asks again for a newer release and ignores bad records", () => {
    const s = parseSnooze(JSON.stringify({ version: "1.4.0", at: now }));
    expect(isSnoozed(s, "1.5.0", now)).toBe(false);
    expect(parseSnooze("{oops")).toBeNull();
    expect(isSnoozed(null, "1.4.0", now)).toBe(false);
  });
});
