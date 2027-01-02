import { describe, expect, it } from "vitest";
import { savingsRank } from "./savingsLevels";

describe("savingsRank", () => {
  it("counts a hair below a level as that level, because the card shows it rounded", () => {
    const float = 49.99999999999999; // what amount * rate sums actually produce
    expect(float < 50).toBe(true); // the previous comparison, in shekels, says "not bronze yet"
    // The old comparison left the card at "התחלה" asking for another ₪0.00; now the month is
    // bronze and the next thing it can honestly ask for is silver.
    expect(savingsRank(float).level?.key).toBe("bronze");
    expect(savingsRank(float).next?.key).toBe("silver");
    expect(savingsRank(float).remaining).toBe(100);
    expect(savingsRank(float).progress).toBe(0);
  });

  it("reads a hair below the next level as having reached it", () => {
    expect(savingsRank(149.9999999).level?.key).toBe("silver");
    expect(savingsRank(149.9999999).next?.key).toBe("gold");
  });

  it("still asks for a real amount before the next level", () => {
    const rank = savingsRank(120);
    expect(rank.level?.key).toBe("bronze");
    expect(rank.next?.key).toBe("silver");
    expect(rank.remaining).toBe(30);
    expect(rank.progress).toBeCloseTo(0.7, 6);
  });

  it("starts at nothing and ends at gold", () => {
    expect(savingsRank(0)).toMatchObject({ level: null, next: { key: "bronze" }, remaining: 50, progress: 0 });
    expect(savingsRank(300)).toMatchObject({ level: { key: "gold" }, next: null, remaining: 0, progress: 1 });
    expect(savingsRank(1000).next).toBeNull();
  });

  it("treats a missing figure as zero rather than as a level", () => {
    expect(savingsRank(Number.NaN).level).toBeNull();
    expect(savingsRank(Number.NaN).remaining).toBe(50);
  });
});
