import { requireOptionalNativeModule } from "expo";

/** One coupon card rendered inside the widget. */
export type WidgetCouponPayload = {
  id: number;
  publicId: string;
  company: string;
  /** Already decrypted — the widget never sees ciphertext. */
  code: string;
  remainingValue: number;
  /** ISO date (yyyy-MM-dd) or null. */
  expiration: string | null;
  /**
   * Absolute path to a logo file in shared storage, or null to fall back to
   * initials. A path rather than a URL: the widget cannot reach Metro-bundled
   * assets, so the app copies the file across. See src/lib/widgetLogos.ts.
   */
  logoFile: string | null;
  /** Optional prepaid card details */
  cardExp?: string | null;
  cvv?: string | null;
  /** One-time coupons only: what the coupon is for, shown instead of the amount. */
  purpose?: string | null;
};

export type WidgetMonthlyRecap = {
  monthKey: string;
  monthLabel: string;
  saved: number;
  previousSaved: number;
  clean: boolean;
  startsAt: string;
  endsAt: string;
};

/**
 * Everything the widget renders. The app precomputes it so the native side is
 * pure presentation — no network, no crypto, no business rules.
 */
export type WidgetPayload = {
  updatedAt: string;
  activeCouponsCount: number;
  oneTimeCouponsCount: number;
  totalRemainingValue: number;
  coupons: WidgetCouponPayload[];
  urgentCoupon?: WidgetCouponPayload | null;
  urgentDaysRemaining?: number | null;
  /**
   * Spendable coupons expiring within the next month, soonest first. The widget
   * derives its scene from these dates at render time, so it stays right on
   * days the app is not opened.
   */
  upcoming?: WidgetCouponPayload[];
  mascotTier?: number;
  /** How many coupons expire within the week. */
  expiringCount?: number;
  /** publicIds of every coupon expiring within the week, soonest first. */
  expiringIds?: string[];
  /**
   * When set, the small widget shows a celebration scene instead of the expiry
   * mascot (e.g. "anniversary"). Null/absent = normal behaviour.
   */
  celebration?: string | null;
  /**
   * The headline that celebration shows, already filled in with the user's own
   * numbers ("25 קופונים בארנק!"). Composed here so the native side stays
   * presentation-only and can never disagree with the app.
   */
  celebrationText?: string | null;
  /**
   * ISO instant the celebration comes down. The widget checks it itself, so a
   * scene still ends on time when the app is not opened again.
   */
  celebrationUntil?: string | null;
  /** Scheduled 1st-of-month recap window (Israel midnight to midnight). */
  monthlyRecap?: WidgetMonthlyRecap | null;
};

export const EMPTY_WIDGET_PAYLOAD: WidgetPayload = {
  updatedAt: new Date(0).toISOString(),
  activeCouponsCount: 0,
  oneTimeCouponsCount: 0,
  totalRemainingValue: 0,
  coupons: [],
  urgentCoupon: null,
  urgentDaysRemaining: null,
  upcoming: [],
  mascotTier: 1,
  expiringCount: 0,
  expiringIds: [],
  celebration: null,
  celebrationText: null,
  celebrationUntil: null,
  monthlyRecap: null,
};

type CouponWidgetNativeModule = {
  setWidgetData(json: string): void;
  getWidgetData(): string | null;
  getSharedDirectory(): string | null;
  peekSharedImport(): string | null;
  completeSharedImport(): void;
  reloadWidgets(): void;
};

// Optional so the app still runs on web and in Expo Go.
const native = requireOptionalNativeModule<CouponWidgetNativeModule>("CouponWidget");

export const isWidgetSupported = native != null;

/** Writes the payload to shared storage and asks the OS to redraw the widget. */
export function setWidgetData(payload: WidgetPayload): void {
  if (!native) return;
  native.setWidgetData(JSON.stringify(payload));
  native.reloadWidgets();
}

export function getWidgetData(): WidgetPayload | null {
  if (!native) return null;
  const json = native.getWidgetData();
  if (!json) return null;
  try {
    return JSON.parse(json) as WidgetPayload;
  } catch {
    return null;
  }
}

/** Clears the widget (e.g. on sign-out) so no coupon data lingers on the home screen. */
export function clearWidgetData(): void {
  setWidgetData(EMPTY_WIDGET_PAYLOAD);
}

export function reloadWidgets(): void {
  native?.reloadWidgets();
}

/** Directory readable by both the app and the widget, or null off-device. */
export function getSharedDirectory(): string | null {
  return native?.getSharedDirectory() ?? null;
}

/**
 * A screenshot the user shared into the app from another app's share sheet,
 * as base64 JPEG, or null when nothing is waiting. Reading it clears it, so a
 * second call returns null until the next share.
 */
export type SharedUsageImport = {
  id: string;
  createdAt: string;
  mode?: "add" | "usage";
  state: "pending";
  imageBase64?: string;
  text?: string;
};

// A shared screenshot is only interesting right after it was shared. If one is
// still sitting in the App Group container minutes later, the hand-off failed
// (or it was left over from a build/test run) and must not pop the usage sheet
// on every subsequent cold launch — expire and clear it instead.
const SHARED_IMPORT_TTL_MS = 10 * 60 * 1000;

export function peekSharedImport(): SharedUsageImport | null {
  const json = native?.peekSharedImport?.();
  if (!json) return null;
  try {
    const parsed = JSON.parse(json) as SharedUsageImport;
    const createdAt = Date.parse(parsed.createdAt);
    if (Number.isFinite(createdAt) && Date.now() - createdAt > SHARED_IMPORT_TTL_MS) {
      completeSharedImport();
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function completeSharedImport(): void {
  native?.completeSharedImport?.();
}
