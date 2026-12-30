import type { DecryptedCoupon } from "@/types/coupon";
import { companyKey } from "./companyName";
import {
  isOneTimeItem,
  oneTimeUsedAt,
  spendEvents,
  savingsRate,
  type TransactionLedgerRow,
  type UsageLedgerRow,
} from "./couponSavings";
import { couponUsedValue } from "./couponTotals";
import { israelParts } from "./israelTime";

/**
 * The numbers behind the Wrapped-style recap (the year, and the short monthly
 * version). Pure over the wallet and its ledger so every figure is unit-tested.
 *
 * Money definitions are the app's own: saved comes from `couponSavings`
 * (value minus cost, on the part actually spent, bought coupons only), spend
 * dates come from `spendEvents`. Nothing here invents a second source of truth.
 */

export type WrappedCoupon = Pick<
  DecryptedCoupon,
  "id" | "value" | "used_value" | "ledger_used_value" | "date_added"
> &
  Partial<Pick<DecryptedCoupon, "company" | "status" | "is_one_time">> & { cost?: number | null };

export type WrappedType = "dealHunter" | "proUser" | "collector" | "starter";

export type WrappedMilestone = {
  kind: "firstUse" | "bigSavingDay" | "peakWeek" | "thousand" | "hundredth" | "streak";
  /** Israel calendar day, `YYYY-MM-DD`. */
  day: string;
  amount?: number;
  count?: number;
  company?: string | null;
};

export type WrappedData = {
  year: number;
  couponsAdded: number;
  totalUses: number;
  /** One-time coupons used to the end this year: items, counted with no money. */
  oneTimeCount: number;
  companies: number;
  monthsActive: number;
  saved: number;
  previousSaved: number;
  /** Savings per month, index 0 = month 1. */
  months: number[];
  /** 1-based month with the most savings, or null. */
  peakMonth: number | null;
  firstUse: { day: string; company: string | null; amount: number } | null;
  topCompany: { name: string; uses: number; saved: number } | null;
  runnersUp: string[];
  places: { name: string; uses: number }[];
  paid: number;
  face: number;
  /** Face value of the coupons actually bought (cost above zero): the base for `discount`. */
  boughtFace: number;
  used: number;
  usedPct: number;
  fullyUsed: number;
  /** 1 - paid/face, 0..1. */
  discount: number;
  /** Real-time uses per hour, 0..23. */
  hours: number[];
  hoursTotal: number;
  peakHour: number | null;
  /** 0 = Sunday. */
  peakWeekday: number | null;
  milestones: WrappedMilestone[];
  type: WrappedType;
};

/** Thresholds for the type rule, in one place so they are easy to tune. */
export const WRAPPED_THRESHOLDS = {
  dealHunterDiscount: 0.3,
  dealHunterUsage: 0.85,
  proUserUsage: 0.85,
  collectorDiscount: 0.3,
  minMonthsForChart: 3,
  minPlaces: 3,
  minUsesForHours: 20,
  minTopCompanyUses: 3,
  minMilestones: 3,
  streakDays: 5,
  maxMilestones: 6,
} as const;

export function pickWrappedType(discount: number, usage: number): WrappedType {
  const t = WRAPPED_THRESHOLDS;
  if (discount >= t.dealHunterDiscount && usage >= t.dealHunterUsage) return "dealHunter";
  if (usage >= t.proUserUsage) return "proUser";
  if (discount >= t.collectorDiscount) return "collector";
  return "starter";
}

/** Israel calendar day (`YYYY-MM-DD`) of an instant. Built from `israelParts`, the app's one Intl path, so it does not depend on a locale's date format. Returns "" for an instant that is not a real date. */
export function israelDay(at: number): string {
  const d = new Date(at);
  if (!Number.isFinite(d.getTime())) return "";
  const p = israelParts(d);
  if (!p) return d.toISOString().slice(0, 10);
  return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
}

function dayNumber(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

function weekdayOf(day: string): number {
  return (dayNumber(day) + 4) % 7; // 1970-01-01 was a Thursday
}

/** The name as the user typed it, trimmed. Grouping uses `companyKey` so "Good Pharm" and "גוד פארם" count once. */
export function brandName(raw: string | null | undefined): string | null {
  const name = (raw ?? "").trim();
  if (!name) return null;
  return name;
}

type Event = { coupon: WrappedCoupon; at: number; amount: number; day: string; saved: number; real: boolean };

export function wrappedYear(
  coupons: WrappedCoupon[],
  usage: UsageLedgerRow[],
  transactions: TransactionLedgerRow[],
  year: number
): WrappedData {
  const t = WRAPPED_THRESHOLDS;
  const usageById = new Map<number, UsageLedgerRow[]>();
  for (const row of usage) {
    const list = usageById.get(row.coupon_id);
    if (list) list.push(row);
    else usageById.set(row.coupon_id, [row]);
  }
  const txById = new Map<number, TransactionLedgerRow[]>();
  for (const row of transactions) {
    const list = txById.get(row.coupon_id);
    if (list) list.push(row);
    else txById.set(row.coupon_id, [row]);
  }

  const events: Event[] = [];
  let previousSaved = 0;
  for (const coupon of coupons) {
    // A one-time coupon with no real cost is an item, not money (see couponSavings).
    // One bought for money is a purchase, and counts here like any other coupon.
    if (isOneTimeItem(coupon)) continue;
    const rate = savingsRate(coupon);
    for (const e of spendEvents(coupon, usageById.get(coupon.id) ?? [], txById.get(coupon.id) ?? [])) {
      const day = israelDay(e.at);
      const y = Number(day.slice(0, 4));
      if (y === year - 1) previousSaved += e.amount * rate;
      if (y !== year) continue;
      events.push({ coupon, at: e.at, amount: e.amount, day, saved: e.amount * rate, real: e.recorded });
    }
  }
  events.sort((a, b) => a.at - b.at);

  // One-time coupons used to the end this year. They are items, not money, so they
  // are counted here and nowhere in the figures below (see couponSavings).
  let oneTimeCount = 0;
  for (const coupon of coupons) {
    if (coupon.is_one_time !== true || coupon.status !== "נוצל") continue;
    const at = oneTimeUsedAt(coupon, usageById.get(coupon.id) ?? [], txById.get(coupon.id) ?? []);
    if (at !== null && israelDay(at).startsWith(`${year}-`)) oneTimeCount += 1;
  }

  const months = Array.from({ length: 12 }, () => 0);
  let saved = 0;
  const activeMonths = new Set<number>();
  const byCompany = new Map<string, { name: string; uses: number; saved: number }>();
  const hours = Array.from({ length: 24 }, () => 0);
  const weekdays = Array.from({ length: 7 }, () => 0);
  let hoursTotal = 0;
  for (const e of events) {
    const month = Number(e.day.slice(5, 7));
    months[month - 1] += e.saved;
    saved += e.saved;
    activeMonths.add(month);
    const name = brandName(e.coupon.company);
    const key = name ? companyKey(name) : "";
    if (name && key) {
      const row = byCompany.get(key) ?? { name, uses: 0, saved: 0 };
      row.uses += 1;
      row.saved += e.saved;
      byCompany.set(key, row);
    }
    if (e.real) {
      const parts = israelParts(new Date(e.at));
      if (parts) {
        hours[parts.hour] += 1;
        hoursTotal += 1;
        weekdays[weekdayOf(e.day)] += 1;
      }
    }
  }

  let peakMonth: number | null = null;
  months.forEach((v, i) => {
    if (v > 0 && (peakMonth === null || v > months[peakMonth - 1])) peakMonth = i + 1;
  });

  const ranked = [...byCompany.entries()].sort((a, b) => b[1].uses - a[1].uses || b[1].saved - a[1].saved);
  const top = ranked[0];

  // Coupons added during the year: what was paid, what it was worth, what was used.
  // A date_added that does not parse is skipped here rather than thrown on.
  const addedThisYear = coupons.filter((c) => {
    if (isOneTimeItem(c) || (c.value ?? 0) <= 0 || !c.date_added) return false;
    const added = Date.parse(c.date_added);
    return Number.isFinite(added) && israelDay(added).startsWith(`${year}-`);
  });
  const paid = addedThisYear.reduce((s, c) => s + Math.max(0, c.cost ?? 0), 0);
  const face = addedThisYear.reduce((s, c) => s + (c.value ?? 0), 0);
  // A coupon that cost nothing (a gift, an employer perk) is not a purchase: left in
  // the base it would read as a 100% discount and turn the type into dealHunter.
  // The discount is measured over the coupons actually bought.
  const boughtFace = addedThisYear
    .filter((c) => (c.cost ?? 0) > 0)
    .reduce((s, c) => s + (c.value ?? 0), 0);
  const used = addedThisYear.reduce(
    (s, c) => s + Math.min(Math.max(0, couponUsedValue(c)), c.value ?? 0),
    0
  );
  const fullyUsed = addedThisYear.filter((c) => c.status === "נוצל").length;
  const usedPct = face > 0 ? Math.round((used / face) * 100) : 0;
  const discount = boughtFace > 0 ? Math.max(0, 1 - paid / boughtFace) : 0;

  const peakHourValue = Math.max(...hours);
  const peakHour = peakHourValue > 0 ? hours.indexOf(peakHourValue) : null;
  const peakWeekdayValue = Math.max(...weekdays);
  const peakWeekday = peakWeekdayValue > 0 ? weekdays.indexOf(peakWeekdayValue) : null;

  const firstReal = events.find((e) => e.real) ?? null;

  return {
    year,
    couponsAdded: addedThisYear.length,
    totalUses: events.length,
    oneTimeCount,
    companies: byCompany.size,
    monthsActive: activeMonths.size,
    saved,
    previousSaved,
    months,
    peakMonth,
    firstUse: firstReal
      ? { day: firstReal.day, company: brandName(firstReal.coupon.company), amount: firstReal.amount }
      : null,
    topCompany: top ? { name: top[1].name, uses: top[1].uses, saved: top[1].saved } : null,
    runnersUp: ranked.slice(1, 3).map(([, row]) => row.name),
    places: ranked.slice(0, 5).map(([, row]) => ({ name: row.name, uses: row.uses })),
    paid,
    face,
    boughtFace,
    used,
    usedPct,
    fullyUsed,
    discount,
    hours,
    hoursTotal,
    peakHour,
    peakWeekday,
    milestones: pickMilestones(events, t.maxMilestones),
    type: pickWrappedType(discount, face > 0 ? used / face : 0),
  };
}

function pickMilestones(events: Event[], max: number): WrappedMilestone[] {
  // The money is real, the day may not be: an event dated to date_added is left out
  // of every "which day" claim, or a bulk import becomes the user's best day.
  const datedEvents = events.filter((e) => e.real);
  if (datedEvents.length === 0) return [];
  const out: WrappedMilestone[] = [];
  const first = datedEvents[0];
  out.push({ kind: "firstUse", day: first.day, amount: first.amount, company: brandName(first.coupon.company) });

  const savedByDay = new Map<string, number>();
  const usesByDay = new Map<string, number>();
  for (const e of datedEvents) {
    savedByDay.set(e.day, (savedByDay.get(e.day) ?? 0) + e.saved);
    usesByDay.set(e.day, (usesByDay.get(e.day) ?? 0) + 1);
  }
  let bigDay: string | null = null;
  for (const [day, v] of savedByDay) if (v > 0 && (bigDay === null || v > (savedByDay.get(bigDay) ?? 0))) bigDay = day;
  if (bigDay) out.push({ kind: "bigSavingDay", day: bigDay, amount: savedByDay.get(bigDay) });

  // Peak week: Sunday-start weeks, the one with the most uses.
  const weeks = new Map<number, { uses: number; saved: number; lastDay: string }>();
  for (const [day, uses] of usesByDay) {
    const key = Math.floor((dayNumber(day) + 4) / 7);
    const w = weeks.get(key) ?? { uses: 0, saved: 0, lastDay: day };
    w.uses += uses;
    w.saved += savedByDay.get(day) ?? 0;
    if (day > w.lastDay) w.lastDay = day;
    weeks.set(key, w);
  }
  let peakWeek: { uses: number; saved: number; lastDay: string } | null = null;
  for (const w of weeks.values()) if (!peakWeek || w.uses > peakWeek.uses) peakWeek = w;
  if (peakWeek && peakWeek.uses >= 3) out.push({ kind: "peakWeek", day: peakWeek.lastDay, count: peakWeek.uses, amount: peakWeek.saved });

  let running = 0;
  for (const e of events) {
    running += e.saved;
    if (running >= 1000) {
      if (e.real) {
        out.push({ kind: "thousand", day: e.day });
        break;
      }
    }
  }
  if (datedEvents.length >= 100) out.push({ kind: "hundredth", day: datedEvents[99].day, count: 100 });

  // Longest run of consecutive days with a use.
  const days = [...usesByDay.keys()].map(dayNumber).sort((a, b) => a - b);
  let best = { len: 0, end: 0 };
  let len = 0;
  days.forEach((d, i) => {
    len = i > 0 && d === days[i - 1] + 1 ? len + 1 : 1;
    if (len > best.len) best = { len, end: d };
  });
  if (best.len >= WRAPPED_THRESHOLDS.streakDays) {
    const end = new Date(best.end * 86_400_000).toISOString().slice(0, 10);
    out.push({ kind: "streak", day: end, count: best.len });
  }

  if (out.length < WRAPPED_THRESHOLDS.minMilestones) return out;
  // Keep the first use on top, the rest in calendar order, capped.
  const [head, ...rest] = out;
  rest.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  return [head, ...rest].slice(0, max);
}

export type DayPart = "morning" | "noon" | "afternoon" | "evening" | "night";

export function dayPartOf(hour: number): DayPart {
  if (hour >= 5 && hour < 11) return "morning";
  if (hour >= 11 && hour < 15) return "noon";
  if (hour >= 15 && hour < 18) return "afternoon";
  if (hour >= 18 && hour < 23) return "evening";
  return "night";
}

/** Rank 1..3 per hour with ties sharing a rank (0 = not on the podium). */
export function hourRanks(hours: number[]): number[] {
  const top = [...new Set(hours)].filter((v) => v > 0).sort((a, b) => b - a).slice(0, 3);
  return hours.map((v) => {
    const k = top.indexOf(v);
    return v > 0 && k >= 0 ? k + 1 : 0;
  });
}

// --------------------------------------------------------------- the scenes

export type WrappedSceneId =
  | "intro"
  | "first"
  | "nums"
  | "saved"
  | "months"
  | "brand"
  | "places"
  | "used"
  | "hours"
  | "moments"
  | "type";

/** Which scenes the year has something real to say in, in playing order. */
export function wrappedYearScenes(d: WrappedData): WrappedSceneId[] {
  const t = WRAPPED_THRESHOLDS;
  if (d.totalUses === 0) return [];
  const ids: WrappedSceneId[] = [];
  if (d.couponsAdded > 0) ids.push("intro");
  if (d.firstUse) ids.push("first");
  ids.push("nums");
  if (d.saved > 0) ids.push("saved");
  if (d.monthsActive >= t.minMonthsForChart && d.peakMonth) ids.push("months");
  if (d.topCompany && d.topCompany.uses >= t.minTopCompanyUses) ids.push("brand");
  if (d.places.length >= t.minPlaces) ids.push("places");
  if (d.face > 0) ids.push("used");
  if (d.hoursTotal >= t.minUsesForHours && d.peakHour !== null) ids.push("hours");
  if (d.milestones.length >= t.minMilestones) ids.push("moments");
  if (d.face > 0 && d.paid > 0) ids.push("type");
  return ids;
}
