import type { BoughtPlace } from "@/hooks/useWhereBought";

/**
 * Places the user corrected by hand, kept on this device only.
 *
 * A correction is about 200 bytes, so the ceiling holds a few hundred. Over it,
 * the oldest corrections go first; one untouched for a year counts as absent.
 */
export const MAX_CORRECTIONS_BYTES = 64 * 1024;
const MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;

export type PlaceCorrection = Partial<BoughtPlace> & { savedAt?: number };
export type PlaceCorrections = Record<string, PlaceCorrection>;

export function readCorrections(raw: string | null, now = Date.now()): PlaceCorrections {
  if (!raw) return {};
  try {
    const saved: unknown = JSON.parse(raw);
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return {};
    return Object.fromEntries(
      Object.entries(saved as PlaceCorrections)
        .filter(([, item]) => item && typeof item === "object")
        // Saved before corrections carried a date: their year starts now.
        .map(([id, item]) => [id, { ...item, savedAt: item.savedAt ?? now }] as const)
        .filter(([, item]) => now - item.savedAt <= MAX_AGE_MS),
    );
  } catch {
    return {};
  }
}

/** The corrections that fit the ceiling, newest first, ready to be stored. */
export function serializeCorrections(corrections: PlaceCorrections): string {
  const newestFirst = Object.entries(corrections).sort(([, a], [, b]) => (b.savedAt ?? 0) - (a.savedAt ?? 0));
  const encoder = new TextEncoder();
  const kept: string[] = [];
  let bytes = 2;
  for (const [id, item] of newestFirst) {
    const entry = `${JSON.stringify(id)}:${JSON.stringify(item)}`;
    bytes += encoder.encode(entry).length + 1;
    if (bytes > MAX_CORRECTIONS_BYTES) break;
    kept.push(entry);
  }
  return `{${kept.join(",")}}`;
}
