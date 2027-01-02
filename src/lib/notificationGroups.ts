/**
 * Display-side grouping for the notification center.
 *
 * Two jobs, both pure so they can be tested without mounting the screen:
 *
 * 1. The arrival. When several notifications go out together the server sends
 *    one push (see supabase/functions/_shared/pushBatch.ts) and the app opens
 *    here. The unread rows are that arrival, and they are shown as one card so
 *    the screen reads as "something came in", not as a list that happened to be
 *    long today.
 * 2. The history. Everything already read is grouped by when it happened, in
 *    words a person uses — היום, אתמול, השבוע, קודם — rather than dates.
 */

export type FeedItem = {
  id: string;
  couponId?: number;
  couponPublicId?: string;
  title: string;
  message: string;
  type: "warning" | "system";
  urgent: boolean;
  /** ISO timestamp of the event, when it has one. Live warnings do not. */
  timestamp?: string | null;
  /** In-app path this notification answers. */
  link?: string | null;
  persistedId?: number;
  kind?: string | null;
};

/** How many rows the arrival card shows before it starts counting the rest. */
export const ARRIVAL_MAX_ROWS = 4;

export type ArrivalCopy = { title: string; subtitle: string };

/**
 * What the arrival card says above its rows.
 *
 * The count is the headline because the count is what the push said: someone
 * who tapped "2 עדכונים חדשים" should land on something that agrees with it.
 */
export function arrivalCopy(count: number): ArrivalCopy {
  if (count <= 0) return { title: "אין עדכונים חדשים", subtitle: "הכול מעודכן" };
  if (count === 1) return { title: "עדכון חדש אחד", subtitle: "מחכה לך כאן" };
  return { title: `${count} עדכונים חדשים`, subtitle: "מחכים לך כאן" };
}

/**
 * The rows the arrival card shows, and how many it holds back.
 *
 * Past four the card would push the history off the screen, so the rest is a
 * line of text — the rows are still there, one tap below.
 */
export function splitArrival<T>(items: T[], max = ARRIVAL_MAX_ROWS): { shown: T[]; rest: number } {
  if (items.length <= max) return { shown: items, rest: 0 };
  return { shown: items.slice(0, max), rest: items.length - max };
}

import { israelDayNumber } from "./israelWeek";
import { israelParts } from "./israelTime";

export type DayBucket = "today" | "yesterday" | "week" | "earlier";

const BUCKET_LABELS: Record<DayBucket, string> = {
  today: "היום",
  yesterday: "אתמול",
  week: "השבוע",
  earlier: "כבר קראת",
};

export function dayBucketLabel(bucket: DayBucket): string {
  return BUCKET_LABELS[bucket];
}

/**
 * The Israel calendar day of an instant, as a day number.
 *
 * The headings and the "לפני N ימים" count are calendar days in the app's calendar, not the
 * device's: a notification that arrived at 00:30 in Israel belongs under היום on a phone in New
 * York too, where it is still 17:30 the day before. Counting elapsed days also made the answer
 * depend on whether a clock change fell in between. Intl unavailable: fall back to the device's day.
 */
function dayNumber(at: Date): number {
  const israel = israelDayNumber(at);
  if (israel !== null) return israel;
  return Math.round(new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime() / 86_400_000);
}

/** Which heading an already-read notification belongs under. */
export function dayBucket(timestamp: string | null | undefined, now: Date = new Date()): DayBucket {
  const time = timestamp ? Date.parse(timestamp) : NaN;
  if (!Number.isFinite(time)) return "earlier";
  const days = dayNumber(now) - dayNumber(new Date(time));
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return "week";
  return "earlier";
}

/**
 * How long ago, in the smallest unit that still says something useful.
 *
 * Anything older than a week gets a date: "לפני 23 יום" is arithmetic nobody
 * wants to do, and the date is what they would look for anyway.
 */
export function relativeTime(timestamp: string | null | undefined, now: Date = new Date()): string {
  const time = timestamp ? Date.parse(timestamp) : NaN;
  if (!Number.isFinite(time)) return "";
  const minutes = Math.floor((now.getTime() - time) / 60_000);
  if (minutes < 1) return "עכשיו";
  if (minutes === 1) return "לפני דקה";
  if (minutes < 60) return `לפני ${minutes} דק׳`;
  const hours = Math.floor(minutes / 60);
  if (hours === 1) return "לפני שעה";
  if (hours < 24 && dayNumber(now) === dayNumber(new Date(time))) return `לפני ${hours} שע׳`;
  const bucket = dayBucket(timestamp, now);
  if (bucket === "yesterday") return "אתמול";
  if (bucket === "week") return `לפני ${dayNumber(now) - dayNumber(new Date(time))} ימים`;
  const date = new Date(time);
  const parts = israelParts(date);
  if (!parts) return `${date.getDate()}.${date.getMonth() + 1}.${String(date.getFullYear()).slice(2)}`;
  return `${parts.d}.${parts.m}.${String(parts.y).slice(2)}`;
}
