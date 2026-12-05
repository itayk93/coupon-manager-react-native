import { startOfWeek } from "./weeklyQuests";

/**
 * The weekly usage streak, derived entirely from the usage ledger.
 *
 * Nothing here is persisted: the streak is recomputed from the ledger's
 * usage timestamps on every render, so it can never disagree with the
 * wallet, and there is no XP table to cheat. XP is a label, not a balance —
 * awarding it would need a backend write, which is a product decision that
 * has not been made.
 *
 * A week counts when it has at least one recorded use. Weeks start Sunday
 * 00:00 local time, as the Israeli week does. The current week is graceful:
 * a streak that was alive last week stays alive until this week ends without
 * a use, so the user has the whole week to keep it going.
 */

export type WeeklyStreak = {
  /** Consecutive active weeks ending this week (or last week, while this week is still open). */
  current: number;
  /** Best run of consecutive active weeks, ever. */
  longest: number;
  /** Whether at least one use landed in the current week. */
  activeThisWeek: boolean;
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** The Sunday 00:00 one week after `weekStart`, calendar-day arithmetic (DST-safe). */
function nextWeekStart(weekStart: Date): Date {
  const d = new Date(weekStart);
  d.setDate(d.getDate() + 7);
  return d;
}

export function weeklyStreak(usageTimestamps: number[], now: Date = new Date()): WeeklyStreak {
  const weeks = new Set<number>();
  for (const ts of usageTimestamps) {
    if (typeof ts !== "number" || Number.isNaN(ts)) continue;
    weeks.add(startOfWeek(new Date(ts)).getTime());
  }

  const thisWeek = startOfWeek(now);
  const thisWeekMs = thisWeek.getTime();
  const activeThisWeek = weeks.has(thisWeekMs);

  // The run that the current streak continues: this week when it already has
  // a use, otherwise last week (the grace rule).
  const runEnd = activeThisWeek ? thisWeek : new Date(thisWeekMs - DAY_MS);
  const runEndWeek = startOfWeek(runEnd);

  let current = 0;
  let w = runEndWeek;
  while (weeks.has(w.getTime())) {
    current += 1;
    w = new Date(w);
    w.setDate(w.getDate() - 7);
  }

  const sorted = [...weeks].sort((a, b) => a - b);
  let longest = 0;
  let run = 0;
  let prev: number | null = null;
  for (const w of sorted) {
    if (prev !== null && nextWeekStart(new Date(prev)).getTime() === w) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > longest) longest = run;
    prev = w;
  }

  return { current, longest, activeThisWeek };
}
