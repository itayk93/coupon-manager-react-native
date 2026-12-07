import { useCallback, useEffect, useState } from "react";
import { AppState, Platform } from "react-native";
import Constants from "expo-constants";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  GateLevel,
  VERSION_MANIFEST_URL,
  VersionManifest,
  evaluateGate,
  isSnoozed,
  parseManifest,
  parseSnooze,
  storeUrlFor,
} from "@/lib/appVersionGate";

const SNOOZE_KEY = "app-version-gate:snooze";
const FETCH_TIMEOUT_MS = 6000;

export type AppVersionGate = {
  level: GateLevel;
  storeUrl: string | null;
  snooze: () => void;
};

/**
 * Native only. Checks the version manifest on launch and each time the app
 * returns to the foreground. Any failure leaves the gate closed.
 */
export function useAppVersionGate(): AppVersionGate {
  const [manifest, setManifest] = useState<VersionManifest | null>(null);
  const [snoozed, setSnoozed] = useState(false);
  const installed = Constants.expoConfig?.version ?? "";

  useEffect(() => {
    if (Platform.OS === "web") return;
    let cancelled = false;

    const check = async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
      try {
        const res = await fetch(`${VERSION_MANIFEST_URL}?t=${Date.now()}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!res.ok) return;
        const parsed = parseManifest(await res.json());
        if (cancelled || !parsed) return;
        setManifest(parsed);
        const snooze = parseSnooze(await AsyncStorage.getItem(SNOOZE_KEY));
        if (!cancelled) setSnoozed(isSnoozed(snooze, parsed.latestVersion, Date.now()));
      } catch {
        // Offline or a bad response: stay out of the way.
      } finally {
        clearTimeout(timer);
      }
    };

    void check();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void check();
    });
    return () => {
      cancelled = true;
      sub.remove();
    };
  }, []);

  const level = evaluateGate(installed, manifest, Platform.OS);

  const snooze = useCallback(() => {
    if (!manifest) return;
    setSnoozed(true);
    AsyncStorage.setItem(
      SNOOZE_KEY,
      JSON.stringify({ version: manifest.latestVersion, at: Date.now() })
    ).catch(() => {});
  }, [manifest]);

  return {
    level: level === "optional" && snoozed ? "none" : level,
    storeUrl: manifest ? storeUrlFor(manifest, Platform.OS) : null,
    snooze,
  };
}
