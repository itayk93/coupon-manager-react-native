import { useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";

/** Cleared on sign-out via localPrivateData. "1" means on; anything else is off. */
const KEY = "nearby_enabled";

const listeners = new Set<(value: boolean) => void>();

export async function readNearbyEnabled(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(KEY)) === "1";
  } catch {
    return false;
  }
}

export async function setNearbyEnabled(value: boolean): Promise<void> {
  listeners.forEach((listener) => listener(value));
  try {
    await AsyncStorage.setItem(KEY, value ? "1" : "0");
  } catch {
    // The switch still works for this session.
  }
}

/** Sign-out: the next person on this device has not turned the reminder on. */
export function forgetNearbyEnabled(): void {
  listeners.forEach((listener) => listener(false));
}

/** The "remind me when I'm near a store" switch. Off until the user turns it on. */
export function useNearbyEnabled(): [boolean, (value: boolean) => void] {
  const [value, setValue] = useState(false);
  useEffect(() => {
    let alive = true;
    readNearbyEnabled().then((stored) => alive && setValue(stored));
    listeners.add(setValue);
    return () => {
      alive = false;
      listeners.delete(setValue);
    };
  }, []);
  return [value, (next) => void setNearbyEnabled(next)];
}
