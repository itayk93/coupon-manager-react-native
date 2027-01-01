import { describe, expect, it } from "vitest";
import {
  arrivalCopy,
  dayBucket,
  dayBucketLabel,
  relativeTime,
  splitArrival,
} from "./notificationGroups";

const now = new Date(2027, 0, 1, 12, 0, 0); // 1 Jan 2027, noon, local time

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
    expect(dayBucket(new Date(2027, 0, 1, 1, 0, 0).toISOString(), now)).toBe("today");
    expect(dayBucket(new Date(2026, 11, 31, 23, 30, 0).toISOString(), now)).toBe("yesterday");
    expect(dayBucket(new Date(2026, 11, 28, 9, 0, 0).toISOString(), now)).toBe("week");
    expect(dayBucket(new Date(2026, 11, 20, 9, 0, 0).toISOString(), now)).toBe("earlier");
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
    expect(relativeTime(new Date(2027, 0, 1, 11, 59, 30).toISOString(), now)).toBe("עכשיו");
    expect(relativeTime(new Date(2027, 0, 1, 11, 59, 0).toISOString(), now)).toBe("לפני דקה");
    expect(relativeTime(new Date(2027, 0, 1, 11, 35, 0).toISOString(), now)).toBe("לפני 25 דק׳");
    expect(relativeTime(new Date(2027, 0, 1, 9, 0, 0).toISOString(), now)).toBe("לפני 3 שע׳");
  });

  it("says yesterday instead of counting hours across midnight", () => {
    expect(relativeTime(new Date(2026, 11, 31, 22, 0, 0).toISOString(), now)).toBe("אתמול");
  });

  it("falls back to a date once 'days ago' stops helping", () => {
    expect(relativeTime(new Date(2026, 11, 20, 9, 0, 0).toISOString(), now)).toBe("20.12.26");
  });

  it("says nothing when there is no time to speak of", () => {
    expect(relativeTime(undefined, now)).toBe("");
  });
});
