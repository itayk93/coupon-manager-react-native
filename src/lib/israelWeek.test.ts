// The device is deliberately not on Israel time, and the instants below cross both of Israel's
// clock changes: a week keyed by its Sunday midnight instant is an hour apart either side of one.
process.env.TZ = "America/New_York";

import { describe, expect, it } from "vitest";
import { israelWeekKey, israelWeekStartInstant } from "./israelWeek";
import { israelParts } from "./israelTime";
import { weeklyStreak } from "./streaks";
import { startOfWeek, weeklyQuests } from "./weeklyQuests";
import type { DecryptedCoupon } from "@/types/coupon";

const ts = (iso: string) => Date.parse(iso);

const coupon = (over: Partial<DecryptedCoupon>) =>
  ({ id: 1, company: "XTRA", code: "1", value: 100, cost: null, expiration: null, date_added: null, status: "פעיל", used_value: 0, ...over }) as unknown as DecryptedCoupon;

describe("the Israeli week", () => {
  it("puts a use half an hour after Sunday midnight in that Sunday's week", () => {
    // 00:30 Sunday in Israel is Saturday afternoon in New York.
    const sundayJustAfterMidnight = "2026-11-29T00:30:00+02:00";
    expect(new Date(sundayJustAfterMidnight).getDay()).toBe(6); // the device says Saturday

    const streak = weeklyStreak([ts(sundayJustAfterMidnight)], new Date("2026-11-29T10:00:00+02:00"));

    expect(streak.activeThisWeek).toBe(true);
    expect(streak.current).toBe(1);
  });

  it("starts the week at Sunday midnight in Israel", () => {
    const start = startOfWeek(new Date("2026-11-29T10:00:00+02:00"));

    expect(start.toISOString()).toBe("2026-11-28T22:00:00.000Z"); // 00:00 on Sunday in Israel
  });

  it("counts consecutive weeks across the spring clock change", () => {
    // Israel moves to summer time on Friday 26 March 2027.
    const streak = weeklyStreak(
      [ts("2027-03-21T12:00:00+02:00"), ts("2027-03-28T12:00:00+03:00")],
      new Date("2027-03-31T12:00:00+03:00"),
    );

    expect(streak).toEqual({ current: 2, longest: 2, activeThisWeek: true });
  });

  it("counts consecutive weeks across the autumn clock change", () => {
    // Israel leaves summer time on Sunday 31 October 2027.
    const streak = weeklyStreak(
      [ts("2027-10-24T12:00:00+03:00"), ts("2027-10-31T12:00:00+02:00")],
      new Date("2027-11-02T12:00:00+02:00"),
    );

    expect(streak).toEqual({ current: 2, longest: 2, activeThisWeek: true });
  });

  it("counts consecutive weeks across the device's spring clock change", () => {
    // The device moves to summer time on Sunday 14 March 2027, so its two Sunday midnights are
    // an hour short of a week apart.
    const streak = weeklyStreak(
      [ts("2027-03-07T12:00:00+02:00"), ts("2027-03-14T12:00:00+02:00")],
      new Date("2027-03-16T12:00:00+02:00"),
    );

    expect(streak.current).toBe(2);
    expect(streak.longest).toBe(2);
  });

  it("counts consecutive weeks across the device's autumn clock change", () => {
    // The device leaves summer time on Sunday 7 November 2027, so its two Sunday midnights are
    // an hour more than a week apart.
    const streak = weeklyStreak(
      [ts("2027-10-31T12:00:00+02:00"), ts("2027-11-07T12:00:00+02:00")],
      new Date("2027-11-09T12:00:00+02:00"),
    );

    expect(streak.current).toBe(2);
    expect(streak.longest).toBe(2);
  });

  it("gives the same week key on both sides of a clock change", () => {
    // Sunday 31 October 2027 is 25 hours long in Israel; its start and its end are the same week.
    expect(israelWeekKey(new Date("2027-10-31T00:30:00+03:00"))).toBe(israelWeekKey(new Date("2027-10-31T23:30:00+02:00")));
    // Tuesday the 2nd is still the week that began on Sunday the 31st; the 8th is the next one.
    expect(israelWeekKey(new Date("2027-11-02T00:30:00+02:00"))).toBe(israelWeekKey(new Date("2027-10-31T12:00:00+02:00")));
    expect(israelWeekKey(new Date("2027-11-08T00:30:00+02:00"))).toBe(israelWeekKey(new Date("2027-10-31T12:00:00+02:00")) + 7);

    // And the week's start instant is midnight on that Sunday in Israel, read back through the
    // same calendar it was built from.
    const startParts = israelParts(israelWeekStartInstant(israelWeekKey(new Date("2027-10-31T12:00:00+02:00"))!))!;
    expect([startParts.y, startParts.m, startParts.d, startParts.hour]).toEqual([2027, 10, 31, 0]);
  });

  it("counts a coupon added just after Sunday midnight as added this week", () => {
    const quests = weeklyQuests(
      [coupon({ id: 1, date_added: "2026-11-29T00:30:00+02:00" })],
      {},
      new Date("2026-11-29T10:00:00+02:00"),
    );

    expect(quests.find((q) => q.key === "organize")?.progress).toBe(1);
  });
});
