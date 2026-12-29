import { describe, expect, it } from "vitest";
import { dayLabel, daysUntilExpiry, remainingPhrase } from "./expiryDays";

// Noon in Israel, the moment the old UTC-midnight maths turned the last day negative.
const noon = new Date("2026-12-29T12:00:00+02:00");

describe("daysUntilExpiry", () => {
  it("counts the last usable day as today, not as yesterday", () => {
    expect(daysUntilExpiry("2026-12-29", noon)).toBe(0);
  });

  it("counts forward in calendar days", () => {
    expect(daysUntilExpiry("2026-12-30", noon)).toBe(1);
    expect(daysUntilExpiry("2027-01-05", noon)).toBe(7);
  });

  it("goes negative once the day has passed", () => {
    expect(daysUntilExpiry("2026-12-28", noon)).toBe(-1);
  });

  it("reads a timestamp as its date", () => {
    expect(daysUntilExpiry("2026-12-30T00:00:00.000Z", noon)).toBe(1);
  });

  it("has nothing to say about a missing or broken date", () => {
    expect(daysUntilExpiry(null, noon)).toBeNull();
    expect(daysUntilExpiry("", noon)).toBeNull();
    expect(daysUntilExpiry("not-a-date", noon)).toBeNull();
  });
});

describe("the sentence", () => {
  it("does not write a number in front of one, two or zero", () => {
    expect(remainingPhrase(0)).toBe("הקופון פג היום");
    expect(remainingPhrase(1)).toBe("נשאר יום אחד");
    expect(remainingPhrase(2)).toBe("נשארו יומיים");
    expect(remainingPhrase(3)).toBe("נשארו 3 ימים");
  });

  it("labels the day", () => {
    expect(dayLabel(0)).toBe("היום");
    expect(dayLabel(1)).toBe("מחר");
    expect(dayLabel(2)).toBe("בעוד יומיים");
    expect(dayLabel(9)).toBe("בעוד 9 ימים");
  });
});
