import { describe, expect, it } from "vitest";
import { buildMonthlyStory, buildYearlyStory, pickPersonality } from "./recapStory";
import type { MonthlyRecap } from "./monthlyRecap";
import type { YearlyRecap } from "./yearlyRecap";

const baseRecap: MonthlyRecap = {
  key: "2026-11",
  label: "נובמבר 2026",
  shortLabel: "נובמבר",
  saved: 141,
  previousSaved: 105,
  delta: 36,
  giftsUsed: 510,
  usageCount: 21,
  oneTimeCount: 3,
  missingCostCount: 0,
  missingCostValue: 0,
  rescuedCount: 2,
  topCompany: "גוד פארם",
  topCompanySaved: 85,
  topCouponName: "גוד פארם 100",
  topCouponSaved: 21,
  lostCount: 0,
  lostValue: 0,
  clean: true,
  isCurrentMonth: false,
  isBestMonth: false,
};

describe("buildMonthlyStory", () => {
  it("opens with an intro and ends with a shareable closing", () => {
    const story = buildMonthlyStory(baseRecap);
    expect(story.scenes[0].kind).toBe("intro");
    expect(story.scenes[story.scenes.length - 1].kind).toBe("closing");
    expect(story.pill).toBe("נובמבר 2026");
  });

  it("tells the full month: hero, gifts, comparison, top company, stats, personality, lost", () => {
    const kinds = buildMonthlyStory(baseRecap).scenes.map((s) => s.kind);
    expect(kinds).toEqual([
      "intro",
      "hero",
      "gifts",
      "compare",
      "topCompany",
      "stats",
      "personality",
      "lost",
      "closing",
    ]);
  });

  it("drops the gifts and stats scenes when there is nothing to tell", () => {
    const story = buildMonthlyStory({
      ...baseRecap,
      giftsUsed: 0,
      usageCount: 0,
      oneTimeCount: 0,
      rescuedCount: 0,
    });
    const kinds = story.scenes.map((s) => s.kind);
    expect(kinds).not.toContain("gifts");
    expect(kinds).not.toContain("stats");
  });

  it("a quiet month gets the quiet hero instead of the comparison", () => {
    const story = buildMonthlyStory({
      ...baseRecap,
      saved: 0,
      giftsUsed: 0,
      previousSaved: 0,
      delta: 0,
      topCompany: null,
      topCompanySaved: 0,
      usageCount: 0,
      oneTimeCount: 0,
      rescuedCount: 0,
    });
    const hero = story.scenes.find((s) => s.kind === "hero");
    expect(hero && hero.kind === "hero" ? hero.amount : -1).toBe(0);
    expect(story.scenes.map((s) => s.kind)).not.toContain("compare");
  });

  it("share text carries the headline numbers", () => {
    const story = buildMonthlyStory(baseRecap);
    expect(story.shareText).toContain("נובמבר 2026");
    expect(story.shareText).toContain("141");
    expect(story.shareText).toContain("גוד פארם");
    expect(story.shareText).toContain("התואר שלי");
  });
});

describe("pickPersonality", () => {
  it("crowns the rescuer when coupons were saved from expiry", () => {
    expect(pickPersonality(baseRecap).title).toBe("מציל הקופונים");
  });

  it("celebrates a record month", () => {
    expect(pickPersonality({ ...baseRecap, rescuedCount: 0, isBestMonth: true }).title).toBe("שובר השיאים");
  });

  it("rests on a quiet month", () => {
    const p = pickPersonality({ ...baseRecap, saved: 0, giftsUsed: 0 });
    expect(p.title).toBe("הארנק בטעינה");
    expect(p.mascot).toBe("snooze");
  });
});

describe("buildYearlyStory", () => {
  const yearly: YearlyRecap = {
    year: 2026,
    monthsActive: 11,
    totalSaved: 4200,
    totalGiftsUsed: 1300,
    totalUsageCount: 180,
    totalOneTimeCount: 30,
    totalRescuedCount: 7,
    totalLostValue: 40,
    totalLostCount: 2,
    bestMonthKey: "2026-09",
    bestMonthLabel: "ספטמבר 2026",
    bestMonthSaved: 620,
    topCompany: "גוד פארם",
    topCompanyWins: 5,
    previousYearSaved: 3000,
    months: Array.from({ length: 12 }, (_, i) => ({
      key: `2026-${String(i + 1).padStart(2, "0")}`,
      shortLabel: "ינו",
      saved: i === 8 ? 620 : 100,
      isBest: i === 8,
    })),
  };

  it("includes the year chart and a comparison line against last year", () => {
    const story = buildYearlyStory(yearly);
    const kinds = story.scenes.map((s) => s.kind);
    expect(kinds).toContain("yearChart");
    const hero = story.scenes.find((s) => s.kind === "hero");
    expect(hero && hero.kind === "hero" ? hero.subline : null).toContain("יותר מהשנה שעברה");
  });

  it("share text sums the year", () => {
    const text = buildYearlyStory(yearly).shareText;
    expect(text).toContain("2026");
    expect(text).toContain("4,200");
    expect(text).toContain("ספטמבר 2026");
  });
});

describe("sceneDurationMs", () => {
  it("gives every scene kind a positive beat, longest where the number lands", async () => {
    const { sceneDurationMs } = await import("./recapStory");
    const kinds = ["intro", "hero", "gifts", "compare", "topCompany", "stats", "personality", "lost", "yearChart", "closing"] as const;
    for (const kind of kinds) {
      expect(sceneDurationMs(kind)).toBeGreaterThanOrEqual(4000);
    }
    expect(sceneDurationMs("hero")).toBeGreaterThan(sceneDurationMs("stats"));
    expect(sceneDurationMs("closing")).toBeGreaterThan(sceneDurationMs("hero"));
  });
});

describe("intro mascot", () => {
  it("opens the month with the hop Itay asked to keep", () => {
    const intro = buildMonthlyStory(baseRecap).scenes[0];
    expect(intro.kind).toBe("intro");
    if (intro.kind === "intro") expect(intro.mascot).toBe("hop");
  });
});
