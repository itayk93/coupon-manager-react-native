import { I18nManager } from "react-native";

/**
 * Guards manual flex rows against double-flipping when the OS runs in RTL.
 *
 * `app/_layout.tsx` calls `I18nManager.allowRTL(true)` so native navigation
 * pushes/gestures match Hebrew, while `I18nManager.isRTL` stays `false` on web
 * and on non-RTL installs. Hardcoding `"row-reverse"` reverses twice whenever
 * `isRTL` is `true`, landing LTR again.
 */
export const isNativeRtl = I18nManager.isRTL;

/** First JSX child lands on the visual right (reading start in Hebrew). */
export const rowStart: "row" | "row-reverse" = isNativeRtl ? "row" : "row-reverse";

/** First JSX child lands on the visual left (reading end in Hebrew). */
export const rowEnd: "row" | "row-reverse" = isNativeRtl ? "row-reverse" : "row";
