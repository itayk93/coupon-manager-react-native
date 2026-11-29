/** Stable across deployments so routine updates do not replay the welcome video. */
export const WEB_LAUNCH_SEEN_KEY = "coupon-master:welcome-seen";
type StorageLike = Pick<Storage, "getItem" | "setItem">;

/** Web deep links are destinations, not a new app launch. Native keeps its cold-launch treatment. */
export function shouldShowLaunch(platform: string, pathname: string, storage?: StorageLike | null, sharedImport = false): boolean {
  if (sharedImport) return false;
  if (platform !== "web") return true;
  if (pathname !== "/" && pathname !== "") return false;
  try { return storage?.getItem(WEB_LAUNCH_SEEN_KEY) !== "1"; } catch { return false; }
}

export function rememberWebLaunch(storage?: StorageLike | null): void {
  try { storage?.setItem(WEB_LAUNCH_SEEN_KEY, "1"); } catch { /* Blocked storage must never prevent entry. */ }
}

/** Pure first-paint decision. Recording the visit happens after commit so StrictMode cannot change the result. */
export function initialLaunchVisible(platform: string, sharedImport = false): boolean {
  if (platform !== "web") return !sharedImport;
  if (typeof window === "undefined") return false;
  let storage: StorageLike | null = null;
  try { storage = window.localStorage; } catch { return false; }
  const visible = shouldShowLaunch(platform, window.location.pathname, storage, sharedImport);
  return visible;
}
