import { Linking, Platform } from "react-native";

import { companyKey } from "@/lib/companyName";

/**
 * Where a voucher code is typed in. For Wolt the redeem-code screen is a
 * universal link (wolt.com/*\/me/redeem-code is listed in Wolt's
 * apple-app-site-association), so on iPhone with Wolt installed it opens the
 * app straight on "מימוש קוד", and without the app it opens the same page in
 * the browser. The code is copied first, so the user only has to paste.
 */
export const WOLT_REDEEM_URL = "https://wolt.com/he/me/redeem-code";

const WOLT_KEYS = new Set(["wolt", "וולט"]);

export type RedeemTarget = { url: string; brand: string };

export function getRedeemTarget(company: string | null | undefined): RedeemTarget | null {
  const key = companyKey(company);
  if (WOLT_KEYS.has(key)) return { url: WOLT_REDEEM_URL, brand: "Wolt" };
  return null;
}

/** Opens the redeem screen. Never throws: a failed open must not undo the copy. */
export async function openRedeemTarget(target: RedeemTarget): Promise<void> {
  try {
    if (Platform.OS === "web" && typeof window !== "undefined") {
      // A plain navigation (not a new tab) is what lets iOS hand a universal
      // link to the installed app.
      window.location.href = target.url;
      return;
    }
    await Linking.openURL(target.url);
  } catch {
    // Copy already landed; the user can still open the app by hand.
  }
}
