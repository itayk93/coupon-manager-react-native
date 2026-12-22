import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

/**
 * Apple's refresh token, kept in this device's Keychain and nowhere else. Its
 * one use is to disconnect "Sign in with Apple" when the account is deleted.
 * One short item, replaced on every sign-in and removed on sign-out.
 */
const KEY = "apple.refresh_token";
const MAX_LENGTH = 1800;

export async function saveAppleToken(token: string | null): Promise<void> {
  if (Platform.OS === "web" || !token || token.length > MAX_LENGTH) return;
  await SecureStore.setItemAsync(KEY, token).catch(() => {});
}

export async function readAppleToken(): Promise<string | null> {
  if (Platform.OS === "web") return null;
  return SecureStore.getItemAsync(KEY).catch(() => null);
}

export async function clearAppleToken(): Promise<void> {
  if (Platform.OS === "web") return;
  await SecureStore.deleteItemAsync(KEY).catch(() => {});
}

/** Whether this account can sign in with Apple, on any device. */
export function usesApple(user: { app_metadata?: { provider?: string; providers?: string[] } } | null | undefined): boolean {
  const meta = user?.app_metadata;
  return meta?.provider === "apple" || Boolean(meta?.providers?.includes("apple"));
}
