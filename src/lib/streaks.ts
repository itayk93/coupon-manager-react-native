import { israelWeekKey } from "./israelWeek";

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
 * 00:00 in Israel, as the Israeli week does, and are identified by the day
 * number of that Sunday rather than by an instant: the instant of Sunday
 * midnight is an hour apart either side of a clock change, so instant keys made
 * two consecutive weeks look unrelated and broke the streak every spring and
 * every autumn. The current week is graceful: a streak that was alive last week
 * stays alive until this week ends without a use, so the user has the whole week
 * to keep it going.
 */

export type WeeklyStreak = {
  /** Consecutive active weeks ending this week (or last week, while this week is still open). */
  current: number;
  /** Best run of consecutive active weeks, ever. */
  longest: number;
  /** Whether at least one use landed in the current week. */
  activeThisWeek: boolean;
};

export function weeklyStreak(usageTimestamps: number[], now: Date = new Date()): WeeklyStreak {
  const weeks = new Set<number>();
  for (const ts of usageTimestamps) {
    if (typeof ts !== "number" || Number.isNaN(ts)) continue;
    const key = israelWeekKey(ts);
    if (key !== null) weeks.add(key);
  }

  const thisWeek = israelWeekKey(now);
  if (thisWeek === null) return { current: 0, longest: 0, activeThisWeek: false };
  const activeThisWeek = weeks.has(thisWeek);

  // The run that the current streak continues: this week when it already has
  // a use, otherwise last week (the grace rule).
  let current = 0;
  let week = activeThisWeek ? thisWeek : thisWeek - 7;
  while (weeks.has(week)) {
    current += 1;
    week -= 7;
  }

  const sorted = [...weeks].sort((a, b) => a - b);
  let longest = 0;
  let run = 0;
  let prev: number | null = null;
  for (const key of sorted) {
    run = prev !== null && key - prev === 7 ? run + 1 : 1;
    if (run > longest) longest = run;
    prev = key;
  }

  return { current, longest, activeThisWeek };
}
