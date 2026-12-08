import { Platform, StyleSheet } from "react-native";

/**
 * Design tokens from "Coupon Master - Redesign".
 *
 * The redesign is a light, warm-neutral system with a blue brand — it replaces
 * the previous dark-first emerald theme. Dark mode is kept (the settings toggle
 * still works) and re-derived from the same brand blue rather than dropped.
 */
export const palette = {
  primary: "#1f6fd1",
  primaryDark: "#154a8f",
  primaryDeep: "#1a5fc0",
  primaryLight: "#5b9bd8",
  primaryTint: "#e8f2fd",
  primaryMuted: "rgba(31, 111, 209, 0.12)",

  secondary: "#5b9bd8",
  accent: "#154a8f",
  info: "#154a8f",
  coral: "#e76f51",
  coralBg: "#fff0eb",
  coralBorder: "#f7c2b3",

  success: "#15803d",
  successBg: "#dcfce7",
  successText: "#15803d",
  warning: "#f59e0b",
  warningBg: "#fef3c7",
  warningText: "#92400e",
  danger: "#dc2626",
  dangerBg: "#fee2e2",
  dangerBorder: "#fecaca",
  dangerText: "#b91c1c",
  neutralBg: "#f3f4f6",
  neutralText: "#475467",

  // Light surfaces
  lightShell: "#eeece5",
  lightBg: "#faf9f6",
  lightCard: "#ffffff",
  // Alpha borders (ink at low opacity), not solid hex: they take on whatever
  // surface sits behind them instead of looking like a grey outline on tints.
  lightCardBorder: "rgba(16, 24, 40, 0.08)",
  lightSurface: "#f2f3f7",
  lightSurfaceAlt: "#eef0f3",
  lightTrack: "#f0f1f6",
  lightDivider: "#f0f1f4",
  lightInput: "#f5f6f8",
  lightInputBorder: "rgba(16, 24, 40, 0.16)",
  lightText: "#101828",
  lightTextSecondary: "#344054",
  lightTextMuted: "#525c6f",
  lightTextSubtle: "#5c667a",
  lightLabel: "#344054",

  white: "#ffffff",
  black: "#000000",
  transparent: "transparent",
};

/** 4px spacing scale. */
export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

/** Display face for headings/figures; body face for everything else. */
export const fonts = {
  display: Platform.select({ web: "Heebo, sans-serif", default: "Heebo_700Bold" }) as string,
  displaySemi: Platform.select({ web: "Heebo, sans-serif", default: "Heebo_700Bold" }) as string,
  body: Platform.select({ web: "Heebo, sans-serif", default: "Heebo_400Regular" }) as string,
  bodyMedium: Platform.select({ web: "Heebo, sans-serif", default: "Heebo_500Medium" }) as string,
  bodyBold: Platform.select({ web: "Heebo, sans-serif", default: "Heebo_700Bold" }) as string,
};

/** Semantic typography roles (minimum 11pt floor). */
export const typeScale = {
  display: { fontSize: 28, lineHeight: 36 },
  title: { fontSize: 22, lineHeight: 28 },
  heading: { fontSize: 18, lineHeight: 24 },
  body: { fontSize: 15, lineHeight: 22 },
  label: { fontSize: 13, lineHeight: 18 },
  caption: { fontSize: 12, lineHeight: 16 },
  micro: { fontSize: 11, lineHeight: 15 },
} as const;

// On desktop web the app renders inside a fixed phone-width frame (see
// app/_layout.tsx). Layout code must size against this, not the browser window,
// or it picks the tablet branch and overflows the 430px frame.
export const DESKTOP_FRAME_WIDTH = 430;
export const DESKTOP_WEB_MIN_WIDTH = 480;

export const radii = {
  sm: 8,
  md: 12,
  lg: 12,
  xl: 16,
  card: 16,
  cardLg: 16,
  hero: 20,
  sheet: 24,
  pill: 999,
};

export type ThemeMode = "dark" | "light";

export function getTheme(_mode: ThemeMode) {
  // "Coupon Master - Redesign" defines a single light system. `isDark` is kept
  // (always false) so consumers that read it keep compiling.
  return {
    isDark: false,

    background: palette.lightBg,
    shell: palette.lightShell,
    card: palette.lightCard,
    cardBorder: palette.lightCardBorder,
    surface: palette.lightSurface,
    surfaceAlt: palette.lightSurfaceAlt,
    track: palette.lightTrack,
    divider: palette.lightDivider,
    inputBg: palette.lightInput,
    inputBorder: palette.lightInputBorder,

    text: palette.lightText,
    textSecondary: palette.lightTextSecondary,
    textMuted: palette.lightTextMuted,
    textSubtle: palette.lightTextSubtle,
    label: palette.lightLabel,

    primary: palette.primary,
    primaryDark: palette.primaryDark,
    primaryDeep: palette.primaryDeep,
    primaryLight: palette.primaryLight,
    primaryTint: palette.primaryTint,
    primaryMuted: palette.primaryMuted,
    secondary: palette.secondary,
    accent: palette.accent,
    info: palette.info,
    coral: palette.coral,
    coralBg: palette.coralBg,
    coralBorder: palette.coralBorder,

    success: palette.success,
    successBg: palette.successBg,
    successText: palette.successText,
    warning: palette.warning,
    warningBg: palette.warningBg,
    warningText: palette.warningText,
    danger: palette.danger,
    dangerBg: palette.dangerBg,
    dangerBorder: palette.dangerBorder,
    dangerText: palette.dangerText,
    neutralBg: palette.neutralBg,
    neutralText: palette.neutralText,

    border: palette.lightCardBorder,
  };
}

export type AppTheme = ReturnType<typeof getTheme>;

/** Card elevation from the design: a barely-there lift, not a drop shadow. */
export const shadows = {
  card: {
    boxShadow: "0px 1px 2px rgba(16, 24, 40, 0.04)",
    elevation: 1,
  },
  lifted: {
    boxShadow: "0px 4px 10px rgba(16, 24, 40, 0.12)",
    elevation: 4,
  },
  brand: {
    boxShadow: "0px 4px 12px rgba(16, 24, 40, 0.14)",
    elevation: 4,
  },
};

