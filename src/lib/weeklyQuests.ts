import type { DecryptedCoupon } from "@/types/coupon";
import { daysUntil } from "./formatDate";
import { israelWeekKey, israelWeekStartInstant } from "./israelWeek";

/**
 * The three weekly quests, derived entirely from data the wallet already has.
 *
 * Nothing here is persisted: progress is recomputed from `date_added` and the
 * usage ledger's latest-usage timestamps on every render, so a quest can never
 * disagree with the wallet, and there is no XP table to cheat. XP is a label,
 * not a balance — awarding it would need a backend write, which is a product
 * decision that has not been made.
 *
 * The week starts Sunday 00:00 in Israel, which is the week the rest of the app counts in.
 */

export type WeeklyQuest = {
  key: "rescue" | "organize" | "first_saving";
  title: string;
  description: string;
  xp: number;
  progress: number;
  target: number;
  done: boolean;
};

/** Sunday 00:00 of the current week, in Israel's calendar. */
export function startOfWeek(now: Date = new Date()): Date {
  const key = israelWeekKey(now);
  // Intl unavailable: fall back to the device's own Sunday rather than throwing.
  if (key === null) {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - d.getDay());
    return d;
  }
  return israelWeekStartInstant(key);
}

/** A coupon is "rescued" when it was used this week and expires within 14 days. */
const RESCUE_WINDOW_DAYS = 14;

export function weeklyQuests(
  coupons: DecryptedCoupon[],
  latestUsageByCoupon: Record<number, number>,
  now: Date = new Date()
): WeeklyQuest[] {
  const startMs = startOfWeek(now).getTime();

  const addedThisWeek = coupons.filter((c) => {
    const t = Date.parse(c.date_added ?? "");
    return !Number.isNaN(t) && t >= startMs;
  }).length;

  const usedThisWeek = new Set(
    Object.entries(latestUsageByCoupon)
      .filter(([, ts]) => ts >= startMs)
      .map(([id]) => Number(id))
  );

  const rescued = coupons.some((c) => {
    if (!usedThisWeek.has(Number(c.id))) return false;
    const days = daysUntil(c.expiration, now);
    return days !== null && days >= 0 && days <= RESCUE_WINDOW_DAYS;
  });

  return [
    {
      key: "rescue",
      title: "להציל קופון לפני שפג",
      description: "ממשו קופון שעומד לפוג תוך שבועיים",
      xp: 50,
      progress: rescued ? 1 : 0,
      target: 1,
      done: rescued,
    },
    {
      key: "organize",
      title: "לסדר את הארנק",
      description: "הוסיפו 3 קופונים שכבר ברשותכם",
      xp: 30,
      progress: Math.min(addedThisWeek, 3),
      target: 3,
      done: addedThisWeek >= 3,
    },
    {
      key: "first_saving",
      title: "חיסכון ראשון השבוע",
      description: "חסכו באמצעות קופון קיים",
      xp: 20,
      progress: usedThisWeek.size > 0 ? 1 : 0,
      target: 1,
      done: usedThisWeek.size > 0,
    },
  ];
}
