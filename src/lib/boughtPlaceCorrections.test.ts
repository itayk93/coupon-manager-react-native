import { describe, expect, it } from "vitest";
import { MAX_CORRECTIONS_BYTES, readCorrections, serializeCorrections, type PlaceCorrections } from "./boughtPlaceCorrections";

const DAY = 24 * 60 * 60 * 1000;
const now = Date.UTC(2026, 11, 23);

describe("corrected places on the device", () => {
  it("stays under the ceiling and lets the oldest go first", () => {
    const many: PlaceCorrections = Object.fromEntries(
      Array.from({ length: 2000 }, (_, i) => [`place-${i}`, { name: "סניף ".repeat(20), savedAt: now + i }]),
    );
    const stored = serializeCorrections(many);
    expect(new TextEncoder().encode(stored).length).toBeLessThanOrEqual(MAX_CORRECTIONS_BYTES);
    const kept = readCorrections(stored, now);
    expect(Object.keys(kept).length).toBeGreaterThan(100);
    expect(kept["place-1999"]).toBeDefined();
    expect(kept["place-0"]).toBeUndefined();
  });

  it("returns what was saved", () => {
    const saved = { "12": { name: "סניף מרכז", latitude: 32, savedAt: now } };
    expect(readCorrections(serializeCorrections(saved), now)).toEqual(saved);
  });

  it("drops a correction after a year and keeps one saved without a date", () => {
    const raw = JSON.stringify({ old: { name: "א", savedAt: now - 366 * DAY }, recent: { name: "ב", savedAt: now - 300 * DAY }, undated: { name: "ג" } });
    expect(readCorrections(raw, now)).toEqual({ recent: { name: "ב", savedAt: now - 300 * DAY }, undated: { name: "ג", savedAt: now } });
  });

  it("reads damaged storage as empty", () => {
    for (const raw of [null, "", "{", "[]", "null", '{"a":null}']) expect(readCorrections(raw, now)).toEqual({});
  });
});
