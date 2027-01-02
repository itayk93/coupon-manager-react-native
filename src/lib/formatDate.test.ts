// The process is deliberately not on Israel time: a date read off the device is the bug these
// tests exist for, and in a UTC process the previous code passed the date-only cases.
process.env.TZ = "America/New_York";

import { describe, expect, it } from "vitest";
import { formatDateShort, formatDateHebrew, daysUntil } from "./formatDate";

describe("formatDateShort", () => {
  it("renders dd/mm/yyyy", () => {
    expect(formatDateShort("2026-08-12")).toBe("12/08/2026");
  });

  it("keeps invalid input as-is", () => {
    expect(formatDateShort("not-a-date")).toBe("not-a-date");
    expect(formatDateShort(null)).toBeNull();
  });
});

describe("formatDateHebrew", () => {
  it("returns the placeholder for a missing date", () => {
    expect(formatDateHebrew(null)).toBe("ללא תוקף");
  });

  it("uses the Hebrew locale for a valid date", () => {
    expect(formatDateHebrew("2026-08-12")).toBe("12.08.2026");
  });
});

describe("the calendar day the app means", () => {
  it("renders a date-only value as that date, not the day before", () => {
    expect(formatDateShort("2026-08-12")).toBe("12/08/2026");
    expect(formatDateHebrew("2026-08-12")).toBe("12.08.2026");
  });

  it("renders an instant on Israel's day", () => {
    expect(formatDateShort("2026-12-01T00:30:00+02:00")).toBe("01/12/2026");
    expect(formatDateShort("2026-11-30T23:30:00+02:00")).toBe("30/11/2026");
    expect(formatDateHebrew("2026-11-30T23:30:00+02:00")).toBe("30.11.2026");
  });

  it("holds across Israel's clock changes", () => {
    expect(formatDateShort("2027-03-26T00:30:00+02:00")).toBe("26/03/2027");
    expect(formatDateShort("2027-10-31T01:30:00+03:00")).toBe("31/10/2027");
  });
});

describe("daysUntil", () => {
  it("is negative when the date is already past", () => {
    expect(daysUntil("2000-01-01")).toBeLessThan(0);
  });

  it("calculates exact calendar days with a reference date", () => {
    const base = new Date(2026, 8, 10, 12, 0);
    expect(daysUntil("2026-09-10", base)).toBe(0);
    expect(daysUntil("2026-09-11", base)).toBe(1);
    expect(daysUntil("2026-09-08", base)).toBe(-2);
  });

  it("returns null for missing or invalid dates", () => {
    expect(daysUntil(null)).toBeNull();
    expect(daysUntil("garbage")).toBeNull();
  });
});
