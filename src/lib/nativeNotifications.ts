import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
import Constants from "expo-constants";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "@/integrations/supabase/client";

export const ANDROID_CHANNEL_ID = "expiry-alerts";
const PUSH_REGISTERED_KEY = "native-push:registered:v1";
const PUSH_DISABLED_KEY = "native-push:disabled:v1";

/**
 * Shows a notification that arrived while the app is open in the app's own
 * way, and says whether it did. Set by `useNotificationRouting`, which puts it
 * in the Dynamic Island on phones that have one.
 */
export type ForegroundPresenter = (notification: Notifications.Notification) => boolean;

let foregroundPresenter: ForegroundPresenter | null = null;

export function setForegroundPresenter(presenter: ForegroundPresenter | null) {
  foregroundPresenter = presenter;
}

function presentInApp(notification: Notifications.Notification): boolean {
  try {
    return foregroundPresenter?.(notification) ?? false;
  } catch {
    return false;
  }
}

/**
 * Without a handler, a notification that arrives while the app is open is
 * delivered silently — no banner, no sound. Registered at module load so it is
 * in place before the first push can land.
 *
 * When the app shows it itself, the system banner and sound step aside so the
 * same message does not arrive twice; it still goes to Notification Center.
 */
Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    const shownInApp = presentInApp(notification);
    return {
      shouldShowBanner: !shownInApp,
      shouldShowList: true,
      shouldPlaySound: !shownInApp,
      shouldSetBadge: false,
    };
  },
});

/** Android shows nothing as a heads-up until a channel exists. */
export async function ensureAndroidChannel() {
  if (Platform.OS !== "android") return;
  await Notifications.setNotificationChannelAsync(ANDROID_CHANNEL_ID, {
    name: "תזכורות תפוגה",
    importance: Notifications.AndroidImportance.DEFAULT,
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
  });
}

/**
 * expo-notifications resolves the EAS project id from the manifest, which is
 * absent in some bare/dev-client builds. Pass it explicitly when we have it.
 */
/**
 * Turn a push-registration failure into something a person can read.
 *
 * These arrive from Apple's own frameworks, in English, phrased for whoever
 * wrote the build — "no valid aps-environment entitlement string found" is a
 * true and completely useless thing to show somebody who tapped "remind me".
 */
function describeTokenFailure(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  if (raw.includes("aps-environment")) {
    return "הגרסה הזאת של האפליקציה נבנתה בלי הרשאת Push. צריך build חדש כדי להפעיל התראות.";
  }
  if (raw.includes("projectId") || raw.includes("project ID")) {
    return "חסר מזהה פרויקט להתראות בגרסה הזאת של האפליקציה.";
  }
  if (/network|timeout|offline/i.test(raw)) {
    return "אין חיבור לשרת ההתראות. נסו שוב עוד רגע.";
  }
  return "לא הצלחנו לרשום את המכשיר לקבלת התראות.";
}

async function fetchExpoToken(): Promise<string | null> {
  const projectId =
    Constants.expoConfig?.extra?.eas?.projectId ??
    (Constants as any)?.easConfig?.projectId;
  try {
    const token = await Notifications.getExpoPushTokenAsync(
      projectId ? { projectId } : undefined,
    );
    return token.data || null;
  } catch (error) {
    throw new Error(describeTokenFailure(error));
  }
}

type NativePushState = {
  supported: boolean;
  permission: "granted" | "denied" | "undetermined";
  subscribed: boolean;
  expoToken?: string | null;
};

async function invokePushFunction(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke("push-notifications", { body });
  if (error) throw new Error(error.message || "שירות ה-Push לא זמין כרגע.");
  if (data?.error) throw new Error(String(data.error));
  return data;
}

export function isNativePushSupported() {
  return Platform.OS === "ios" || Platform.OS === "android";
}

export async function getNativePushState(): Promise<NativePushState> {
  if (!isNativePushSupported()) {
    return { supported: false, permission: "undetermined", subscribed: false };
  }

  const settings = await Notifications.getPermissionsAsync();
  let expoToken: string | null = null;

  if (settings.status === "granted") {
    try {
      expoToken = await fetchExpoToken();
    } catch {
      expoToken = null;
    }
  }

  if (expoToken) await AsyncStorage.setItem(PUSH_REGISTERED_KEY, "true");

  return {
    supported: true,
    permission:
      settings.status === "granted"
        ? "granted"
        : settings.status === "denied"
          ? "denied"
          : "undetermined",
    // A temporary token/network failure must not turn local reminders back on.
    subscribed: Boolean(expoToken) || (await AsyncStorage.getItem(PUSH_REGISTERED_KEY)) === "true",
    expoToken,
  };
}

export async function subscribeToNativePush() {
  if (!isNativePushSupported()) {
    throw new Error("התראות Push נייטיביות נתמכות רק ב-iOS או Android.");
  }

  const settings = await Notifications.getPermissionsAsync();
  if (settings.status !== "granted") {
    const requested = await Notifications.requestPermissionsAsync();
    if (requested.status !== "granted") {
      throw new Error("לא ניתנה הרשאה להתראות.");
    }
  }

  await ensureAndroidChannel();

  const expoToken = await fetchExpoToken();
  if (!expoToken) {
    throw new Error("לא התקבל token של Expo.");
  }

  // The account comes from the caller's JWT on the server; nothing about the
  // identity is taken from this body.
  await invokePushFunction({
    action: "subscribe-expo",
    expo_token: expoToken,
    platform: Platform.OS,
  });

  await AsyncStorage.setItem(PUSH_REGISTERED_KEY, "true");
  await AsyncStorage.removeItem(PUSH_DISABLED_KEY);
  const { clearLocalExpiryAlerts } = await import("./localExpiryAlerts");
  await clearLocalExpiryAlerts();

  return expoToken;
}

/** The account this process has registered the device for, or is registering. */
let registration: { userId: number; done: Promise<void> } | null = null;

/**
 * Re-register a device that already granted notification permission, without
 * asking anything again. Expo tokens rotate (reinstall, OS restore, a new
 * build) and the server row is the only thing send-expiry-alerts can aim at,
 * so every app launch re-asserts it — once per account, however many components
 * ask, because each call wakes an Edge Function while the wallet is loading.
 * A user who switched the toggle off stays off. Failures (signed out, offline,
 * a build without the push entitlement) are swallowed and leave the account
 * unmarked, so the next caller tries again.
 */
export function syncNativePushRegistration(userId: number): Promise<void> {
  if (registration?.userId === userId) return registration.done;
  const attempt = { userId, done: Promise.resolve() };
  registration = attempt;
  attempt.done = registerGrantedDevice().then((registered) => {
    if (!registered && registration === attempt) registration = null;
  });
  return attempt.done;
}

/** True once the server holds this device's current token. */
async function registerGrantedDevice(): Promise<boolean> {
  if (!isNativePushSupported()) return false;
  try {
    if ((await AsyncStorage.getItem(PUSH_DISABLED_KEY)) === "true") return false;
    const settings = await Notifications.getPermissionsAsync();
    if (settings.status !== "granted") return false;
    const expoToken = await fetchExpoToken();
    if (!expoToken) return false;
    await invokePushFunction({
      action: "subscribe-expo",
      expo_token: expoToken,
      platform: Platform.OS,
    });
    await AsyncStorage.setItem(PUSH_REGISTERED_KEY, "true");
    return true;
  } catch {
    // Signed out or offline — the next caller tries again.
    return false;
  }
}

/**
 * Drops this device's push row for the account that is signing out, without
 * touching the user's own on/off preference. Best effort: an offline sign-out
 * must still work, and the row is useless to the account that just left.
 * Must run while the old token is still valid, because the function identifies
 * the caller by that token.
 */
export async function removeDevicePushRegistration(): Promise<void> {
  if (!isNativePushSupported()) return;
  try {
    const expoToken = await fetchExpoToken();
    if (!expoToken) return;
    await invokePushFunction({ action: "unsubscribe-expo", expo_token: expoToken });
    await AsyncStorage.removeItem(PUSH_REGISTERED_KEY);
  } catch {
    // Offline or signed out already: the next sign-in registers this device again.
  }
}

export async function unsubscribeFromNativePush() {
  if (!isNativePushSupported()) return;
  // An explicit off survives token rotation and the launch-time re-sync below.
  await AsyncStorage.setItem(PUSH_DISABLED_KEY, "true");

  // Revoking the OS permission makes the token unreadable. Turning the switch
  // off must still work in that state, so a failure here is not fatal.
  let expoToken: string | null = null;
  try {
    expoToken = await fetchExpoToken();
  } catch {
    return;
  }
  if (!expoToken) return;

  await invokePushFunction({ action: "unsubscribe-expo", expo_token: expoToken });
  await AsyncStorage.removeItem(PUSH_REGISTERED_KEY);
}

export async function sendTestNativePush() {
  if (!isNativePushSupported()) {
    throw new Error("התראות Push נייטיביות נתמכות רק ב-iOS או Android.");
  }
  await invokePushFunction({
    action: "test-user",
    payload: {
      title: "קופון מאסטר",
      body: "זוהי התראת בדיקה. מערכת ה-Push פעילה.",
      url: "/notifications",
      tag: "coupon-master-test",
    },
  });
}
