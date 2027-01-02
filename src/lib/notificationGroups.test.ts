// The process is deliberately not on Israel time. The headings and the day counts are Israel
// calendar days, so this file only proves anything when the device clock disagrees with them;
// in a UTC or Israel process the previous code passed every case here.
process.env.TZ = "America/New_York";

import { describe, expect, it } from "vitest";
import {
  arrivalCopy,
  dayBucket,
  dayBucketLabel,
  relativeTime,
  splitArrival,
} from "./notificationGroups";

// 1 Jan 2027, noon in Israel. Written with an explicit offset, because the headings and the day
// counts are Israel calendar days and must not move with the process timezone.
const now = new Date("2027-01-01T12:00:00+02:00");

describe("arrivalCopy", () => {
  it("agrees with the push that opened the screen", () => {
    expect(arrivalCopy(2).title).toBe("2 עדכונים חדשים");
    expect(arrivalCopy(5).title).toBe("5 עדכונים חדשים");
  });

  it("does not say 'one notifications'", () => {
    expect(arrivalCopy(1)).toEqual({ title: "עדכון חדש אחד", subtitle: "מחכה לך כאן" });
  });

  it("has something to say when nothing is waiting", () => {
    expect(arrivalCopy(0).title).toBe("אין עדכונים חדשים");
  });
});

describe("splitArrival", () => {
  const rows = Array.from({ length: 7 }, (_, index) => index);

  it("shows everything when the batch is small", () => {
    expect(splitArrival(rows.slice(0, 3))).toEqual({ shown: [0, 1, 2], rest: 0 });
  });

  it("keeps the first four and counts the rest", () => {
    expect(splitArrival(rows)).toEqual({ shown: [0, 1, 2, 3], rest: 3 });
  });

  it("shows exactly four without a counter at the boundary", () => {
    expect(splitArrival(rows.slice(0, 4))).toEqual({ shown: [0, 1, 2, 3], rest: 0 });
  });
});

describe("dayBucket", () => {
  it("groups by calendar day, not by 24 hours", () => {
    expect(dayBucket("2027-01-01T01:00:00+02:00", now)).toBe("today");
    expect(dayBucket("2026-12-31T23:30:00+02:00", now)).toBe("yesterday");
    expect(dayBucket("2026-12-28T09:00:00+02:00", now)).toBe("week");
    expect(dayBucket("2026-12-20T09:00:00+02:00", now)).toBe("earlier");
  });

  it("treats a missing or broken timestamp as old news", () => {
    expect(dayBucket(null, now)).toBe("earlier");
    expect(dayBucket("not a date", now)).toBe("earlier");
  });

  it("names the headings the way people say them", () => {
    expect(dayBucketLabel("today")).toBe("היום");
    expect(dayBucketLabel("yesterday")).toBe("אתמול");
    expect(dayBucketLabel("week")).toBe("השבוע");
    expect(dayBucketLabel("earlier")).toBe("כבר קראת");
  });
});

describe("relativeTime", () => {
  it("counts up in the unit that still means something", () => {
    expect(relativeTime("2027-01-01T11:59:30+02:00", now)).toBe("עכשיו");
    expect(relativeTime("2027-01-01T11:59:00+02:00", now)).toBe("לפני דקה");
    expect(relativeTime("2027-01-01T11:35:00+02:00", now)).toBe("לפני 25 דק׳");
    expect(relativeTime("2027-01-01T09:00:00+02:00", now)).toBe("לפני 3 שע׳");
  });

  it("says yesterday instead of counting hours across midnight", () => {
    expect(relativeTime("2026-12-31T22:00:00+02:00", now)).toBe("אתמול");
  });

  it("falls back to a date once 'days ago' stops helping", () => {
    expect(relativeTime("2026-12-20T09:00:00+02:00", now)).toBe("20.12.26");
  });


  it("counts days in Israel's calendar, whatever the phone's clock says", () => {
    // 00:30 on 1 January in Israel is still 17:30 on 31 December in New York, where the previous
    // code filed it under אתמול and said "לפני 24 שעות" instead of the day it happened.
    const afterMidnight = "2027-01-01T00:30:00+02:00";
    expect(dayBucket(afterMidnight, new Date("2027-01-01T23:00:00+02:00"))).toBe("today");
    expect(relativeTime(afterMidnight, new Date("2027-01-01T23:00:00+02:00"))).toBe("לפני 22 שע׳");
    // Two and a half hours earlier, but on the day before: a day, not a count of hours.
    expect(relativeTime("2026-12-31T22:00:00+02:00", new Date("2027-01-01T00:30:00+02:00"))).toBe("אתמול");
  });

  it("says nothing when there is no time to speak of", () => {
    expect(relativeTime(undefined, now)).toBe("");
  });
});
