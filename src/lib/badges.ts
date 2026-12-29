import type { DecryptedCoupon } from "@/types/coupon";
import { daysUntil } from "./formatDate";
import { startOfWeek } from "./weeklyQuests";

/**
 * The collectible badges, derived entirely from data the wallet already has.
 *
 * Nothing here is persisted: unlocks are recomputed from the coupons, the
 * usage ledger and the monthly savings on every render, so a badge can never
 * disagree with the wallet, and there is no XP table to cheat. XP is a label,
 * not a balance — awarding it would need a backend write, which is a product
 * decision that has not been made.
 *
 * The catalog here is the client-derivable subset of the catalog the backend
 * prompt defines (`gamification-backend-prompt.md`): `gift_giver` and
 * `challenge_winner` need server-side knowledge (a claimed share, a settled
 * challenge), so they are deliberately absent. `streak_4` belongs to the
 * streaks feature, not this one.
 */

export type Badge = {
  key: "first_rescue" | "ten_uses" | "hundred_saved_month" | "gold_month" | "organized_10";
  title: string;
  description: string;
  xp: number;
  unlocked: boolean;
};

export type BadgeUsageRow = {
  coupon_id: number;
  /** Milliseconds since epoch. */
  timestamp: number;
};

/** A use within this many days of expiry counts as a rescue, same as the weekly quest. */
const RESCUE_WINDOW_DAYS = 14;

function endOfDay(ms: number): number {
  const d = new Date(ms);
  d.setHours(23, 59, 59, 999);
  return d.getTime();
}

export function badges(
  coupons: DecryptedCoupon[],
  usage: BadgeUsageRow[],
  savingsByMonth: Record<string, number>
): Badge[] {
  const couponById = new Map(coupons.map((c) => [Number(c.id), c]));

  const rescued = usage.some((row) => {
    const c = couponById.get(Number(row.coupon_id));
    if (!c?.expiration) return false;
    const expMs = Date.parse(c.expiration);
    if (Number.isNaN(expMs)) return false;
    if (row.timestamp > endOfDay(expMs)) return false;
    const days = daysUntil(c.expiration, new Date(row.timestamp));
    return days !== null && days >= 0 && days <= RESCUE_WINDOW_DAYS;
  });

  const monthValues = Object.values(savingsByMonth).filter((v) => typeof v === "number" && !Number.isNaN(v));
  const bestMonth = monthValues.length > 0 ? Math.max(...monthValues) : 0;
  // Sums of shekel amounts land on 99.99999999999999 often enough to matter: the
  // user sees a round 100 in the app and the badge stays locked. Compare agorot.
  const bestMonthAgorot = Math.round(bestMonth * 100);

  const addedByWeek = new Map<number, number>();
  for (const c of coupons) {
    const t = Date.parse(c.date_added ?? "");
    if (Number.isNaN(t)) continue;
    const week = startOfWeek(new Date(t)).getTime();
    addedByWeek.set(week, (addedByWeek.get(week) ?? 0) + 1);
  }
  const organizedWeek = [...addedByWeek.values()].some((n) => n >= 10);

  return [
    {
      key: "first_rescue",
      title: "מציל ראשון",
      description: "מימשת קופון עד שבועיים לפני שפג",
      xp: 25,
      unlocked: rescued,
    },
    {
      key: "ten_uses",
      title: "יד אמן",
      description: "מימשת קופונים 10 פעמים",
      xp: 50,
      unlocked: usage.length >= 10,
    },
    {
      key: "hundred_saved_month",
      title: "חודש של מאה",
      description: "חסכת ₪100 בחודש קלנדרי אחד",
      xp: 50,
      unlocked: bestMonthAgorot >= 10000,
    },
    {
      key: "gold_month",
      title: "חודש זהב",
      description: "חסכת ₪300 בחודש קלנדרי אחד",
      xp: 80,
      unlocked: bestMonthAgorot >= 30000,
    },
    {
      key: "organized_10",
      title: "סדר בקופות",
      description: "הוספת 10 קופונים בשבוע אחד",
      xp: 30,
      unlocked: organizedWeek,
    },
  ];
}
