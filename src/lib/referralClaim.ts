import AsyncStorage from "@react-native-async-storage/async-storage";
import { randomUUID } from "expo-crypto";
import { supabase } from "@/integrations/supabase/client";
import {
  isPendingReferralFresh,
  normalizeReferralCode,
  type PendingReferral,
} from "@/lib/referral";

/**
 * The device half of referral attribution: hold the code from the link until
 * there is an account to attach it to, then hand it to the server once.
 *
 * Everything here is best-effort and silent. A referral is worth money to a
 * partner and nothing to the person registering, so it must never be the
 * reason a sign-up shows an error or takes a second longer.
 */

const PENDING_KEY = "referral:pending";
const INSTALL_KEY = "referral:install_id";
const CLAIMED_KEY = "referral:claimed";
/** Which account the marker belongs to, so the next one on the phone can claim. */
const CLAIMED_BY_KEY = "referral:claimed_by";

export async function savePendingReferral(rawCode: unknown): Promise<boolean> {
  const code = normalizeReferralCode(rawCode);
  if (!code) return false;
  try {
    // Deliberately overwrites: the most recent link someone actually tapped is
    // the best guess at who brought them. The server still enforces that only
    // the first *claim* counts, so this cannot re-point an existing account.
    const pending: PendingReferral = { code, savedAt: Date.now() };
    await AsyncStorage.setItem(PENDING_KEY, JSON.stringify(pending));
    return true;
  } catch {
    return false;
  }
}

async function readPendingReferral(): Promise<PendingReferral | null> {
  try {
    const raw = await AsyncStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingReferral;
    return normalizeReferralCode(parsed?.code) && typeof parsed?.savedAt === "number"
      ? parsed
      : null;
  } catch {
    return null;
  }
}

/**
 * A random id minted on first launch and kept for the life of the install.
 *
 * Not a device id — the platforms stopped handing those out, for good reasons.
 * Deleting the app resets it, which is exactly why the server treats a repeat
 * as a flag for a human to look at and never as an automatic rejection. Only
 * its hash is ever sent.
 */
async function installId(): Promise<string | null> {
  try {
    const existing = await AsyncStorage.getItem(INSTALL_KEY);
    if (existing) return existing;
    const fresh = randomUUID();
    await AsyncStorage.setItem(INSTALL_KEY, fresh);
    return fresh;
  } catch {
    return null;
  }
}

/**
 * Attach the signed-in account to whatever chain its link came from.
 *
 * Called after the account exists, not at sign-up: with email verification the
 * row in `users` may not be there yet, and Google sign-in never passes through
 * the registration screen at all. Safe to call on every launch — the server
 * locks attribution to the first claim, and the local marker keeps it to one
 * request per install regardless.
 */
export async function claimPendingReferral(): Promise<void> {
  try {
    const { data: session } = await supabase.auth.getSession();
    const userId = session.session?.user?.id ?? null;

    if (await AsyncStorage.getItem(CLAIMED_KEY)) {
      const claimedBy = await AsyncStorage.getItem(CLAIMED_BY_KEY);
      if (!claimedBy || claimedBy === userId) {
        // This account has already claimed, so a link tapped since then cannot
        // count for anyone. Leaving the code here let the next person to sign in
        // on this phone claim a link this account tapped.
        await AsyncStorage.removeItem(PENDING_KEY);
        return;
      }
      // The marker belongs to an account that is no longer signed in (a sign-out
      // that never ran, an expired session). It must not stop this one claiming.
      await AsyncStorage.multiRemove([CLAIMED_KEY, CLAIMED_BY_KEY]);
    }

    const pending = await readPendingReferral();
    if (!isPendingReferralFresh(pending, Date.now())) {
      if (pending) await AsyncStorage.removeItem(PENDING_KEY);
      return;
    }

    if (!userId) return;

    const { data, error } = await supabase.functions.invoke("claim-referral", {
      body: { code: pending!.code, install_id: await installId() },
    });
    if (error) {
      const status = (error as { context?: { status?: number } })?.context?.status;
      // A 4xx is the server answering ("invalid code", "already claimed"), so the
      // code is spent. Only a missing connection or a gateway keeps it for the
      // next launch; retrying a refusal sent the same request on every app open.
      if (!(typeof status === "number" && status >= 400 && status < 500)) return;
      await AsyncStorage.multiSet([
        [CLAIMED_KEY, "rejected"],
        [CLAIMED_BY_KEY, userId],
      ]);
      await AsyncStorage.removeItem(PENDING_KEY);
      return;
    }

    // Anything but a transport failure is final. Retrying an invalid code or a
    // second claim on every launch would be a request per app open, forever.
    await AsyncStorage.multiSet([
      [CLAIMED_KEY, String(data?.status ?? "unknown")],
      [CLAIMED_BY_KEY, userId],
    ]);
    await AsyncStorage.removeItem(PENDING_KEY);
  } catch {
    // Attribution is not worth an error in front of someone signing up.
  }
}

/** Sign-out clears the marker so the next account on this phone can claim. */
export async function resetReferralClaim(): Promise<void> {
  try {
    await AsyncStorage.multiRemove([CLAIMED_KEY, CLAIMED_BY_KEY]);
  } catch {
    // Nothing to do; the server refuses a second claim anyway.
  }
}
