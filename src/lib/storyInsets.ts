/**
 * Where the top of a full-screen story may start.
 *
 * The story lives in a `Modal` with `statusBarTranslucent`, and inside a Modal
 * the safe-area provider often reports zeros. Falling back to one iPhone
 * constant is wrong: the top inset is 47 on an iPhone 12, 62 on an iPhone 16
 * Pro under the Dynamic Island, and 24-28 on an Android punch-hole. So take
 * the largest of the live insets, the insets measured at launch, and a floor
 * for the platform.
 *
 * Pure on purpose: no React Native imports, so the device table can be tested.
 */
export type StoryInsetsInput = {
  liveTop?: number | null;
  liveBottom?: number | null;
  launchTop?: number | null;
  launchBottom?: number | null;
  platform?: string;
  statusBarHeight?: number | null;
};

export type StoryInsets = { top: number; bottom: number };

/** Progress bar sits this far below the safe-area top (its own paddingTop). */
export const STORY_PROGRESS_PAD = 8;

/** Vertical extent of the black cutouts, measured from the top of the screen. */
export const CUTOUT_BOTTOM = {
  /** Dynamic Island: 11pt margin + 37pt tall. */
  island: 48,
  /** Notch on the 12/13/14 family. */
  notch: 47,
  /** Android punch-hole: 12dp radius inside a 24dp status bar. */
  punchHole: 24,
  none: 0,
} as const;

export function storyInsets(input: StoryInsetsInput = {}): StoryInsets {
  const platform = input.platform ?? "ios";
  const liveTop = Math.max(0, input.liveTop ?? 0);
  const launchTop = Math.max(0, input.launchTop ?? 0);
  const known = Math.max(liveTop, launchTop);

  // With no reading at all, assume the smallest cutout we ship to rather than
  // letting the headline sit under the status bar.
  const floorTop =
    platform === "android"
      ? Math.max(24, input.statusBarHeight ?? 0)
      : known > 0
        ? 20
        : 44;

  const top = Math.max(known, floorTop);
  const bottom = Math.max(0, input.liveBottom ?? 0, input.launchBottom ?? 0, platform === "android" ? 12 : 16);
  return { top, bottom };
}

/** Where the progress bar's top edge lands, which is what must clear the cutout. */
export function storyProgressTop(insets: StoryInsets): number {
  return insets.top + STORY_PROGRESS_PAD;
}
