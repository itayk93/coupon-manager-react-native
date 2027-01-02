import { israelMidnightInstant, israelParts } from "./israelTime";

/**
 * The Israeli week, as a number.
 *
 * Weeks start Sunday, as the Israeli week does, and a week is identified by the day number of that
 * Sunday (days since 1970-01-01) rather than by an instant. That matters for a streak: the instant
 * of Sunday midnight is an hour apart before and after a clock change, so keying a week by its
 * instant makes two consecutive weeks look like they are not consecutive, and the streak breaks
 * every spring and every autumn.
 */

const DAY_MS = 86_400_000;

/** The Israel calendar day of an instant, as a day number. */
export function israelDayNumber(at: Date | number): number | null {
  const parts = israelParts(typeof at === "number" ? new Date(at) : at);
  if (!parts) return null;
  return Math.round(Date.UTC(parts.y, parts.m - 1, parts.d) / DAY_MS);
}

/** The Sunday that starts the Israel week an instant falls in, as a day number. */
export function israelWeekKey(at: Date | number): number | null {
  const day = israelDayNumber(at);
  if (day === null) return null;
  const weekday = new Date(day * DAY_MS).getUTCDay(); // 0 = Sunday
  return day - weekday;
}

/** The instant of 00:00 on a week key's Sunday, in Israel. */
export function israelWeekStartInstant(weekKey: number): Date {
  const day = new Date(weekKey * DAY_MS);
  return israelMidnightInstant(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate());
}
