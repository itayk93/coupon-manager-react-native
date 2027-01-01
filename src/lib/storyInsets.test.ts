import { describe, expect, it } from "vitest";
import { CUTOUT_BOTTOM, storyInsets, storyProgressTop } from "./storyInsets";

/**
 * The cutout is the one thing that must never be covered: a headline under the
 * Dynamic Island is invisible, and the progress bar runs full width through
 * the middle of the screen where every cutout sits.
 */
type Device = {
  name: string;
  platform: "ios" | "android";
  width: number;
  height: number;
  /** The safe-area top the OS reports on this device. */
  top: number;
  bottom: number;
  cutout: number;
  /** Where the headline starts: safe top + progress (3) + label row. */
};

const DEVICES: Device[] = [
  { name: "iPhone SE (3rd gen)", platform: "ios", width: 375, height: 667, top: 20, bottom: 0, cutout: CUTOUT_BOTTOM.none },
  { name: "iPhone 12 mini", platform: "ios", width: 360, height: 780, top: 50, bottom: 34, cutout: CUTOUT_BOTTOM.notch },
  { name: "iPhone 12", platform: "ios", width: 390, height: 844, top: 47, bottom: 34, cutout: CUTOUT_BOTTOM.notch },
  { name: "iPhone 15", platform: "ios", width: 393, height: 852, top: 59, bottom: 34, cutout: CUTOUT_BOTTOM.island },
  { name: "iPhone 16 Pro", platform: "ios", width: 402, height: 874, top: 62, bottom: 34, cutout: CUTOUT_BOTTOM.island },
  { name: "iPhone 16 Pro Max", platform: "ios", width: 440, height: 956, top: 62, bottom: 34, cutout: CUTOUT_BOTTOM.island },
  { name: "Pixel 8", platform: "android", width: 412, height: 915, top: 24, bottom: 16, cutout: CUTOUT_BOTTOM.punchHole },
  { name: "Galaxy S24", platform: "android", width: 360, height: 780, top: 28, bottom: 16, cutout: CUTOUT_BOTTOM.punchHole },
];

describe("story insets per device", () => {
  for (const d of DEVICES) {
    it(`${d.name}: the progress bar clears its cutout`, () => {
      const insets = storyInsets({ launchTop: d.top, launchBottom: d.bottom, platform: d.platform });
      expect(insets.top).toBe(d.top);
      // The bottom keeps a floor so the last scene is not jammed against the edge.
      expect(insets.bottom).toBe(Math.max(d.bottom, d.platform === "android" ? 12 : 16));
      expect(storyProgressTop(insets)).toBeGreaterThanOrEqual(d.cutout + 8);
    });

    it(`${d.name}: the live reading wins over the launch reading`, () => {
      const insets = storyInsets({ liveTop: d.top, liveBottom: d.bottom, launchTop: 0, launchBottom: 0, platform: d.platform });
      expect(insets.top).toBe(d.top);
      expect(storyProgressTop(insets)).toBeGreaterThanOrEqual(d.cutout + 8);
    });
  }
});

describe("story insets when the modal reports nothing", () => {
  it("uses the launch metrics, so a Pro Max keeps its 62pt", () => {
    const insets = storyInsets({ liveTop: 0, liveBottom: 0, launchTop: 62, launchBottom: 34, platform: "ios" });
    expect(insets).toEqual({ top: 62, bottom: 34 });
  });

  it("never falls under the smallest iPhone status bar", () => {
    const insets = storyInsets({ platform: "ios" });
    expect(insets.top).toBe(44);
    expect(storyProgressTop(insets)).toBeGreaterThanOrEqual(CUTOUT_BOTTOM.notch);
  });

  it("keeps an Android punch-hole clear with no reading at all", () => {
    const insets = storyInsets({ platform: "android", statusBarHeight: 32 });
    expect(insets.top).toBe(32);
    expect(storyProgressTop(insets)).toBeGreaterThanOrEqual(CUTOUT_BOTTOM.punchHole + 8);
  });

  it("gives the bottom safe area a floor so the last scene is not jammed", () => {
    expect(storyInsets({ platform: "ios", launchTop: 47, launchBottom: 0 }).bottom).toBe(16);
    expect(storyInsets({ platform: "android", launchTop: 24, launchBottom: 0 }).bottom).toBe(12);
  });
});
