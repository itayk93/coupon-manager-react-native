// A device on UTC: Israel's own clock changes are the ones between the weeks here.
process.env.TZ = "UTC";

import { describe, expect, it } from "vitest";
import { weeklyStreak } from "./streaks";

const ts = (iso: string) => Date.parse(iso);

describe("the Israeli week on a device that keeps UTC", () => {
  it("counts consecutive weeks across the spring clock change", () => {
    // Israel moves to summer time on Friday 26 March 2027: the two Sundays are a week short an hour.
    const streak = weeklyStreak(
      [ts("2027-03-21T12:00:00+02:00"), ts("2027-03-28T12:00:00+03:00")],
      new Date("2027-03-31T12:00:00+03:00"),
    );

    expect(streak).toEqual({ current: 2, longest: 2, activeThisWeek: true });
  });

  it("counts consecutive weeks across the autumn clock change", () => {
    // Israel leaves summer time on Sunday 31 October 2027: the two Sundays are a week and an hour.
    const streak = weeklyStreak(
      [ts("2027-10-24T12:00:00+03:00"), ts("2027-10-31T12:00:00+02:00")],
      new Date("2027-11-02T12:00:00+02:00"),
    );

    expect(streak).toEqual({ current: 2, longest: 2, activeThisWeek: true });
  });
});
