import { describe, expect, it } from "vitest";
import { weeklyStreak } from "./streaks";

// A Saturday: the current week started Sunday 2026-11-29.
const NOW = new Date("2026-12-05T15:00:00");
const ts = (iso: string) => Date.parse(iso);

describe("weeklyStreak", () => {
  it("is zero with no usage", () => {
    expect(weeklyStreak([], NOW)).toEqual({ current: 0, longest: 0, activeThisWeek: false });
  });

  it("counts a use this week", () => {
    const r = weeklyStreak([ts("2026-12-02T10:00:00")], NOW);
    expect(r).toEqual({ current: 1, longest: 1, activeThisWeek: true });
  });

  it("keeps the streak alive through the current week (grace)", () => {
    const r = weeklyStreak([ts("2026-11-25T10:00:00")], NOW);
    expect(r).toEqual({ current: 1, longest: 1, activeThisWeek: false });
  });

  it("drops the streak when the last use is two weeks back", () => {
    const r = weeklyStreak([ts("2026-11-18T10:00:00")], NOW);
    expect(r.current).toBe(0);
    expect(r.longest).toBe(1);
    expect(r.activeThisWeek).toBe(false);
  });

  it("counts consecutive weeks ending this week", () => {
    const r = weeklyStreak(
      [ts("2026-12-01T10:00:00"), ts("2026-11-24T10:00:00"), ts("2026-11-17T10:00:00")],
      NOW
    );
    expect(r).toEqual({ current: 3, longest: 3, activeThisWeek: true });
  });

  it("counts consecutive weeks ending last week while this week is open", () => {
    const r = weeklyStreak([ts("2026-11-24T10:00:00"), ts("2026-11-17T10:00:00")], NOW);
    expect(r).toEqual({ current: 2, longest: 2, activeThisWeek: false });
  });

  it("a gap breaks the run but longest keeps the best", () => {
    const r = weeklyStreak(
      [
        ts("2026-12-01T10:00:00"), // this week
        ts("2026-11-10T10:00:00"), // two weeks of a 2-run
        ts("2026-11-03T10:00:00"),
      ],
      NOW
    );
    expect(r.current).toBe(1);
    expect(r.longest).toBe(2);
  });

  it("multiple uses in one week count once", () => {
    const r = weeklyStreak(
      [ts("2026-12-01T08:00:00"), ts("2026-12-03T20:00:00"), ts("2026-11-30T09:00:00")],
      NOW
    );
    expect(r).toEqual({ current: 1, longest: 1, activeThisWeek: true });
  });

  it("a use on Sunday 00:00 belongs to the new week", () => {
    const r = weeklyStreak([ts("2026-11-29T00:00:00")], NOW);
    expect(r.activeThisWeek).toBe(true);
    expect(r.current).toBe(1);
  });

  it("a use on Saturday 23:59 belongs to the ending week", () => {
    const r = weeklyStreak([ts("2026-11-28T23:59:00")], NOW);
    expect(r.activeThisWeek).toBe(false);
    expect(r.current).toBe(1);
  });
});
