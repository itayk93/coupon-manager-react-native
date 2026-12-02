import { formatIls } from "./formatIls";
import { israelMonthLabel, previousYearMonth } from "./israelTime";
import type { MonthlyRecap } from "./monthlyRecap";
import type { YearlyRecap } from "./yearlyRecap";
import type { KuponiState } from "@/components/ui/Kuponi";

/**
 * The story model behind the Wrapped-style recap player.
 *
 * Every recap (monthly or yearly) becomes an ordered list of full-screen
 * scenes: one idea each, one bold color world each, short playful copy.
 * Pure so the narrative — which scenes appear, in what order, with which
 * words — is unit-tested without rendering a pixel.
 */

export type ScenePalette = {
  background: [string, string];
  accent: string;
  onBackground: string;
  muted: string;
};

export type StoryScene =
  | { kind: "intro"; palette: ScenePalette; title: string; subtitle: string; mascot: KuponiState }
  | {
      kind: "hero";
      palette: ScenePalette;
      kicker: string;
      amount: number;
      subline: string | null;
      best: boolean;
      mascot: KuponiState;
    }
  | {
      kind: "gifts";
      palette: ScenePalette;
      amount: number;
      line: string;
      mascot: KuponiState;
    }
  | {
      kind: "compare";
      palette: ScenePalette;
      currentLabel: string;
      current: number;
      previousLabel: string;
      previous: number;
      line: string;
    }
  | {
      kind: "topCompany";
      palette: ScenePalette;
      company: string;
      amount: number;
      line: string;
    }
  | {
      kind: "stats";
      palette: ScenePalette;
      rows: { value: number; label: string }[];
    }
  | {
      kind: "personality";
      palette: ScenePalette;
      title: string;
      line: string;
      mascot: KuponiState;
    }
  | {
      kind: "lost";
      palette: ScenePalette;
      clean: boolean;
      lostValue: number;
      lostCount: number;
      line: string;
      mascot: KuponiState;
    }
  | {
      kind: "yearChart";
      palette: ScenePalette;
      months: { shortLabel: string; saved: number; isBest: boolean }[];
      line: string;
    }
  | { kind: "closing"; palette: ScenePalette; title: string; lines: string[] };

export type RecapStory =
  | { period: "month"; key: string; pill: string; scenes: StoryScene[]; shareText: string }
  | { period: "year"; key: string; pill: string; scenes: StoryScene[]; shareText: string };

const PALETTES = {
  indigo: { background: ["#0b1035", "#1e1b6b"], accent: "#a5b4fc", onBackground: "#ffffff", muted: "#c7d2fe" },
  emerald: { background: ["#052e22", "#065f46"], accent: "#6ee7b7", onBackground: "#ffffff", muted: "#a7f3d0" },
  magenta: { background: ["#3b0764", "#86198f"], accent: "#f0abfc", onBackground: "#ffffff", muted: "#f5d0fe" },
  amber: { background: ["#431407", "#9a3412"], accent: "#fcd34d", onBackground: "#ffffff", muted: "#fde68a" },
  azure: { background: ["#082f49", "#075985"], accent: "#7dd3fc", onBackground: "#ffffff", muted: "#bae6fd" },
  slate: { background: ["#0f172a", "#1e293b"], accent: "#5eead4", onBackground: "#ffffff", muted: "#cbd5e1" },
  lime: { background: ["#1a2e05", "#3f6212"], accent: "#bef264", onBackground: "#ffffff", muted: "#d9f99d" },
  crimson: { background: ["#450a0a", "#991b1b"], accent: "#fca5a5", onBackground: "#ffffff", muted: "#fecaca" },
  gold: { background: ["#422006", "#a16207"], accent: "#fde047", onBackground: "#ffffff", muted: "#fef08a" },
  teal: { background: ["#042f2e", "#0f766e"], accent: "#5eead4", onBackground: "#ffffff", muted: "#99f6e4" },
} satisfies Record<string, ScenePalette>;

export type Personality = { title: string; line: string; mascot: KuponiState };

/**
 * Per-scene pacing for the story clock. Wrapped-style recaps breathe: the
 * scenes where a number lands stay up longest, connective scenes move on
 * sooner, and the closing card waits for a tap rather than racing away.
 */
export function sceneDurationMs(kind: StoryScene["kind"]): number {
  switch (kind) {
    case "intro": return 5200;
    case "hero": return 6400;
    case "gifts": return 5400;
    case "compare": return 5400;
    case "topCompany": return 5200;
    case "stats": return 5000;
    case "personality": return 5600;
    case "lost": return 5600;
    case "yearChart": return 5600;
    case "closing": return 8000;
  }
}

/** The month's alter ego, from what actually happened in it. */
export function pickPersonality(recap: MonthlyRecap): Personality {
  if (recap.saved <= 0 && recap.giftsUsed <= 0) {
    return { title: "הארנק בטעינה", line: "חודש של מנוחה. קופוני כבר מחדד את הזכוכית לחודש הבא.", mascot: "snooze" };
  }
  if (recap.rescuedCount >= 2) {
    return {
      title: "מציל הקופונים",
      line: `${recap.rescuedCount} חילוצים בשנייה ה-90. לא עלינו.`,
      mascot: "trophy",
    };
  }
  if (recap.isBestMonth) {
    return { title: "שובר השיאים", line: "שיא חדש בארנק. הרמה הבאה: אגדות.", mascot: "cheering" };
  }
  if (recap.clean && recap.usageCount >= 10) {
    return { title: "מנצל אלוף", line: "אפס פספוסים. כל קופון נוצל עד השקל האחרון.", mascot: "trophy" };
  }
  if (recap.delta > 0 && recap.previousSaved > 0) {
    return { title: "במגמת עלייה", line: "חודש אחר חודש, רק למעלה. הגרף שלך מתרגש.", mascot: "approve" };
  }
  if (recap.giftsUsed > recap.saved && recap.giftsUsed > 0) {
    return { title: "אספן המתנות", line: "החודש אחרים שילמו. אתה רק אספת.", mascot: "gift" };
  }
  return { title: "צייד הדילים", line: "מחיר מלא? לא מכיר. אתה יודע איפה ההנחות גרות.", mascot: "scanning" };
}

/** The year's alter ego. */
export function pickYearlyPersonality(recap: YearlyRecap): Personality {
  if (recap.totalRescuedCount >= 5) {
    return {
      title: "מציל השנה",
      line: `${recap.totalRescuedCount} חילוצים בשנייה ה-90. שנה שלמה, אפס נפגעים.`,
      mascot: "trophy",
    };
  }
  if (recap.totalSaved >= 1000) {
    return { title: `אלוף החיסכון של ${recap.year}`, line: "ארבע ספרות של חיסכון. השנה עבדה בשבילך.", mascot: "cheering" };
  }
  if (recap.monthsActive >= 10) {
    return { title: "שחקן עונה מלאה", line: "כמעט כל חודש השאיר חיסכון. עקביות זה שם המשחק.", mascot: "cheering" };
  }
  if (recap.totalGiftsUsed > recap.totalSaved && recap.totalGiftsUsed > 0) {
    return { title: "אספן המתנות", line: "השנה אחרים שילמו. אתה רק אספת.", mascot: "gift" };
  }
  return { title: `צייד הדילים של ${recap.year}`, line: "שנה שלמה בלי מחיר מלא. ככה זה נראה.", mascot: "scanning" };
}

function monthlyShareText(recap: MonthlyRecap, personality: Personality): string {
  const lines = [`הסיכום שלי ל${recap.label} בקופון מאסטר 🐴`];
  if (recap.saved > 0) {
    lines.push(`חסכתי ${formatIls(Math.round(recap.saved))}`);
  }
  if (recap.giftsUsed > 0) {
    lines.push(`ועוד ${formatIls(Math.round(recap.giftsUsed))} ממתנות והטבות`);
  }
  if (recap.topCompany && recap.topCompanySaved > 0) {
    lines.push(`השיאנית: ${recap.topCompany} (${formatIls(Math.round(recap.topCompanySaved))})`);
  }
  if (recap.usageCount > 0) {
    lines.push(`${recap.usageCount} שימושים החודש`);
  }
  if (recap.clean && recap.saved > 0) {
    lines.push("חודש נקי. אפס קופונים מתו בחינם 💪");
  }
  lines.push(`התואר שלי: ${personality.title}`);
  return lines.join("\n");
}

function yearlyShareText(recap: YearlyRecap, personality: Personality): string {
  const lines = [`הסיכום השנתי שלי ל${recap.year} בקופון מאסטר 🐴`];
  if (recap.totalSaved > 0) {
    lines.push(`חסכתי ${formatIls(Math.round(recap.totalSaved))} השנה`);
  }
  if (recap.totalGiftsUsed > 0) {
    lines.push(`ועוד ${formatIls(Math.round(recap.totalGiftsUsed))} ממתנות והטבות`);
  }
  if (recap.bestMonthLabel && recap.bestMonthSaved > 0) {
    lines.push(`החודש הכי חזק: ${recap.bestMonthLabel} (${formatIls(Math.round(recap.bestMonthSaved))})`);
  }
  if (recap.topCompany) {
    lines.push(`השיאנית של השנה: ${recap.topCompany}`);
  }
  lines.push(`התואר שלי: ${personality.title}`);
  return lines.join("\n");
}

/** Builds the Wrapped-style scene sequence for a month. */
export function buildMonthlyStory(recap: MonthlyRecap): RecapStory {
  const scenes: StoryScene[] = [];
  const prevLabel = israelMonthLabel(previousYearMonth(recap.key), false);
  const quiet = recap.saved <= 0 && recap.giftsUsed <= 0;
  const personality = pickPersonality(recap);

  scenes.push({
    kind: "intro",
    palette: PALETTES.indigo,
    title: `הסיכום של ${recap.label}`,
    subtitle: "חודש שלם של דילים, בכמה קלפים. קופוני כבר קופץ.",
    mascot: "hop",
  });

  if (!quiet && recap.saved > 0) {
    scenes.push({
      kind: "hero",
      palette: PALETTES.emerald,
      kicker: `ב${recap.shortLabel} חסכת`,
      amount: Math.round(recap.saved),
      subline: recap.giftsUsed > 0 ? null : recap.isBestMonth ? "החודש הכי חזק שלך. בפער." : null,
      best: recap.isBestMonth,
      mascot: "cheering",
    });
  }

  if (recap.giftsUsed > 0) {
    scenes.push({
      kind: "gifts",
      palette: PALETTES.magenta,
      amount: Math.round(recap.giftsUsed),
      line:
        recap.saved > 0
          ? "וחכה, יש עוד — ממתנות והטבות:"
          : "המתנות עשו את החודש:",
      mascot: "gift",
    });
  }

  if (quiet) {
    scenes.push({
      kind: "hero",
      palette: PALETTES.slate,
      kicker: `${recap.shortLabel} היה שקט`,
      amount: 0,
      subline: "גם קופוני נח מדי פעם. בחודש הבא חוזרים לצוד.",
      best: false,
      mascot: "snooze",
    });
  } else {
    scenes.push({
      kind: "compare",
      palette: PALETTES.amber,
      currentLabel: recap.shortLabel,
      current: Math.round(recap.saved),
      previousLabel: prevLabel,
      previous: Math.round(recap.previousSaved),
      line:
        recap.previousSaved === 0 && recap.saved > 0
          ? "הספירה התחילה. פתיחה יפה."
          : recap.delta > 0
            ? `${Math.round(recap.delta)} שקל מעל ${prevLabel}. הכיוון נכון.`
            : recap.delta < 0
              ? `${prevLabel} ניצח בסיבוב הזה. החודש מחזירים.`
              : `שוויון מושלם עם ${prevLabel}. עקביות זה גם ניצחון.`,
    });
  }

  if (recap.topCompany && recap.topCompanySaved > 0) {
    scenes.push({
      kind: "topCompany",
      palette: PALETTES.azure,
      company: recap.topCompany,
      amount: Math.round(recap.topCompanySaved),
      line: `השיאנית של ${recap.shortLabel}, בלי עיניים רעות:`,
    });
  }

  const statRows: { value: number; label: string }[] = [];
  if (recap.usageCount > 0) statRows.push({ value: recap.usageCount, label: "פעמים שהקופונים עבדו" });
  if (recap.oneTimeCount > 0) statRows.push({ value: recap.oneTimeCount, label: "חד-פעמיים שנוצלו עד הסוף" });
  if (recap.rescuedCount > 0) statRows.push({ value: recap.rescuedCount, label: "חולצו בשנייה ה-90" });
  if (statRows.length > 0) {
    scenes.push({ kind: "stats", palette: PALETTES.slate, rows: statRows });
  }

  scenes.push({
    kind: "personality",
    palette: PALETTES.lime,
    title: personality.title,
    line: personality.line,
    mascot: personality.mascot,
  });

  scenes.push({
    kind: "lost",
    palette: recap.clean ? PALETTES.gold : PALETTES.crimson,
    clean: recap.clean,
    lostValue: Math.round(recap.lostValue),
    lostCount: recap.lostCount,
    line: recap.clean
      ? "אפס קופונים מתו בחינם. הכול נוצל עד הסוף."
      : recap.lostCount === 1
        ? "קופון אחד פג לפני שהספקת. קורה גם לאלופים."
        : `${recap.lostCount} קופונים פגו לפני שנוצלו. בחודש הבא נשים לב מוקדם יותר.`,
    mascot: recap.clean ? "trophy" : "concerned",
  });

  const closingLines: string[] = [];
  if (recap.saved > 0) closingLines.push(`חסכת ${formatIls(Math.round(recap.saved))}`);
  if (recap.giftsUsed > 0) closingLines.push(`ועוד ${formatIls(Math.round(recap.giftsUsed))} ממתנות`);
  if (recap.topCompany && recap.topCompanySaved > 0) closingLines.push(`השיאנית: ${recap.topCompany}`);
  closingLines.push(`התואר: ${personality.title}`);
  scenes.push({ kind: "closing", palette: PALETTES.teal, title: `${recap.label}. חתום.`, lines: closingLines });

  return {
    period: "month",
    key: recap.key,
    pill: recap.label,
    scenes,
    shareText: monthlyShareText(recap, personality),
  };
}

/** Builds the Wrapped-style scene sequence for a year. */
export function buildYearlyStory(recap: YearlyRecap): RecapStory {
  const scenes: StoryScene[] = [];
  const personality = pickYearlyPersonality(recap);

  scenes.push({
    kind: "intro",
    palette: PALETTES.indigo,
    title: `${recap.year}. איזו שנה.`,
    subtitle: "שנה שלמה של דילים, בכמה קלפים. קופוני כבר במקום.",
    mascot: "cheering",
  });

  if (recap.totalSaved > 0) {
    scenes.push({
      kind: "hero",
      palette: PALETTES.emerald,
      kicker: `ב${recap.year} חסכת`,
      amount: Math.round(recap.totalSaved),
      subline:
        recap.previousYearSaved > 0
          ? recap.totalSaved > recap.previousYearSaved
            ? `${Math.round(recap.totalSaved - recap.previousYearSaved)} שקל יותר מהשנה שעברה`
            : "טיפה פחות משנה שעברה. השנה מסדרים."
          : null,
      best: recap.totalSaved >= 1000,
      mascot: "cheering",
    });
  }

  if (recap.totalGiftsUsed > 0) {
    scenes.push({
      kind: "gifts",
      palette: PALETTES.magenta,
      amount: Math.round(recap.totalGiftsUsed),
      line: "והמתנות של השנה? כבוד:",
      mascot: "gift",
    });
  }

  if (recap.bestMonthKey && recap.bestMonthSaved > 0) {
    scenes.push({
      kind: "yearChart",
      palette: PALETTES.amber,
      months: recap.months,
      line: `${recap.bestMonthLabel} שיחק בליגה אחרת: ${Math.round(recap.bestMonthSaved)} שקל`,
    });
  }

  if (recap.topCompany) {
    scenes.push({
      kind: "topCompany",
      palette: PALETTES.azure,
      company: recap.topCompany,
      amount: 0,
      line: `השיאנית של ${recap.year}: ${recap.topCompanyWins} חודשים במקום הראשון. לא זזה.`,
    });
  }

  const statRows: { value: number; label: string }[] = [];
  if (recap.totalUsageCount > 0) statRows.push({ value: recap.totalUsageCount, label: "פעמים שהקופונים עבדו" });
  if (recap.totalOneTimeCount > 0) statRows.push({ value: recap.totalOneTimeCount, label: "חד-פעמיים שנוצלו" });
  if (recap.totalRescuedCount > 0) statRows.push({ value: recap.totalRescuedCount, label: "חולצו בשנייה ה-90" });
  statRows.push({ value: recap.monthsActive, label: "חודשים שהארנק נשם" });
  scenes.push({ kind: "stats", palette: PALETTES.slate, rows: statRows });

  scenes.push({
    kind: "personality",
    palette: PALETTES.lime,
    title: personality.title,
    line: personality.line,
    mascot: personality.mascot,
  });

  if (recap.totalLostCount > 0 || recap.totalSaved > 0) {
    scenes.push({
      kind: "lost",
      palette: recap.totalLostCount === 0 ? PALETTES.gold : PALETTES.crimson,
      clean: recap.totalLostCount === 0,
      lostValue: Math.round(recap.totalLostValue),
      lostCount: recap.totalLostCount,
      line:
        recap.totalLostCount === 0
          ? "שנה שלמה, אפס קופונים מתו בחינם."
          : `${recap.totalLostCount} קופונים פגו השנה לפני שנוצלו. בשנה הבאה נשים לב מוקדם.`,
      mascot: recap.totalLostCount === 0 ? "trophy" : "concerned",
    });
  }

  const closingLines: string[] = [];
  if (recap.totalSaved > 0) closingLines.push(`חסכת ${formatIls(Math.round(recap.totalSaved))}`);
  if (recap.bestMonthLabel && recap.bestMonthSaved > 0) closingLines.push(`החודש הכי חזק: ${recap.bestMonthLabel}`);
  if (recap.topCompany) closingLines.push(`השיאנית: ${recap.topCompany}`);
  closingLines.push(`התואר: ${personality.title}`);
  scenes.push({ kind: "closing", palette: PALETTES.teal, title: `${recap.year}. חתומה.`, lines: closingLines });

  return {
    period: "year",
    key: String(recap.year),
    pill: `סיכום ${recap.year}`,
    scenes,
    shareText: yearlyShareText(recap, personality),
  };
}
