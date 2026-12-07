/**
 * Store-version gate: decides whether the installed native build must, or
 * should, be replaced by a newer store release.
 *
 * Expo OTA updates (expo-updates) only swap JavaScript. A change to native
 * code ships as a new store binary, and people do not update on their own, so
 * old binaries stay in the wild. This gate reads a small JSON file that the web
 * deploy serves (`public/app-version.json`) and compares it with the installed
 * version. To retire old builds, raise `minVersion` and deploy; no store
 * release is needed.
 *
 * It fails open. A missing file, bad JSON, no network or a missing store link
 * all mean "show nothing", because locking people out by mistake is worse than
 * letting an old build run.
 */

export type GateLevel = "none" | "optional" | "required";

export type VersionManifest = {
  minVersion: string;
  latestVersion: string;
  iosUrl: string | null;
  androidUrl: string | null;
};

export const VERSION_MANIFEST_URL = "https://coupon-master-dun.vercel.app/app-version.json";

/** How long an "optional" prompt stays dismissed for the same latest version. */
export const OPTIONAL_SNOOZE_MS = 3 * 24 * 60 * 60 * 1000;

const VERSION_PATTERN = /^\d+(\.\d+){0,2}$/;

function parts(version: string): number[] | null {
  const trimmed = version.trim();
  if (!VERSION_PATTERN.test(trimmed)) return null;
  const nums = trimmed.split(".").map(Number);
  while (nums.length < 3) nums.push(0);
  return nums;
}

/** -1, 0 or 1; null when either side is not a plain x.y.z version. */
export function compareVersions(a: string, b: string): -1 | 0 | 1 | null {
  const pa = parts(a);
  const pb = parts(b);
  if (!pa || !pb) return null;
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] < pb[i]) return -1;
    if (pa[i] > pb[i]) return 1;
  }
  return 0;
}

function cleanUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return /^https:\/\//.test(value.trim()) ? value.trim() : null;
}

/** Returns null for anything that is not a usable manifest. */
export function parseManifest(raw: unknown): VersionManifest | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.minVersion !== "string" || typeof r.latestVersion !== "string") return null;
  if (!parts(r.minVersion) || !parts(r.latestVersion)) return null;
  return {
    minVersion: r.minVersion.trim(),
    latestVersion: r.latestVersion.trim(),
    iosUrl: cleanUrl(r.iosUrl),
    androidUrl: cleanUrl(r.androidUrl),
  };
}

export function storeUrlFor(manifest: VersionManifest, os: string): string | null {
  if (os === "ios") return manifest.iosUrl;
  if (os === "android") return manifest.androidUrl;
  return null;
}

/**
 * "required" below `minVersion`, "optional" below `latestVersion`, else "none".
 * Nothing to open means nothing to ask for, so no link gives "none".
 */
export function evaluateGate(installed: string, manifest: VersionManifest | null, os: string): GateLevel {
  if (!manifest || !storeUrlFor(manifest, os)) return "none";
  const vsMin = compareVersions(installed, manifest.minVersion);
  if (vsMin === null) return "none";
  if (vsMin < 0) return "required";
  const vsLatest = compareVersions(installed, manifest.latestVersion);
  return vsLatest !== null && vsLatest < 0 ? "optional" : "none";
}

export type Snooze = { version: string; at: number } | null;

export function parseSnooze(raw: string | null): Snooze {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    if (v && typeof v.version === "string" && typeof v.at === "number") return v;
  } catch {
    // Fall through: an unreadable record is no record.
  }
  return null;
}

/** An optional prompt stays quiet for a few days, but a newer release asks again. */
export function isSnoozed(snooze: Snooze, latest: string, now: number): boolean {
  return Boolean(snooze) && snooze!.version === latest && now - snooze!.at < OPTIONAL_SNOOZE_MS;
}
