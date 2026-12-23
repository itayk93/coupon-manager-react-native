// Supabase Edge Function: send-engagement-alerts
//
// The things worth saying that nobody triggers by doing anything:
//
//   monthly_summary    what last month was worth, once a month
//   idle_money         balance nobody has looked at in a season
//   coupon_milestone   the 1st, 10th, 50th, 100th coupon in the wallet
//   expired_unused     a coupon that ran out with money still on it
//   weekly_pick        on Sunday, the coupon to start the week with
//
// All of them are recomputed from the same coupon rows on every run — none of them
// is an event that happens once. What keeps them from repeating is the
// notification_events ledger, through the dedupe key each one picks below.
//
// Invoked daily by pg_cron. Runs hourly-safe: a user inside their quiet window
// is skipped by deliver() and picked up on the next run.
//
// Env vars:
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY  - injected automatically
//   BREVO_API_KEY, BREVO_SENDER_EMAIL, BREVO_SENDER_NAME - email delivery
//   UNSUBSCRIBE_SECRET, APP_BASE_URL         - links in the mail footer
//   ENGAGEMENT_CRON_TOKEN (falls back to EXPIRY_CRON_TOKEN) - the pg_cron job
//   SSRF_ALLOWED_HOSTS must include api.brevo.com and exp.host

import { corsHeadersFor, jsonResponse } from '../_shared/cors.ts';
import { isServiceRoleCall, requireAdminMfa } from '../_shared/auth.ts';
import { createServiceClient, type PushSubscriptionRow } from '../_shared/push.ts';
import { deliver, type DeliveryPrefs, type DeliveryUser } from '../_shared/deliver.ts';
import { money, monthName } from '../_shared/notificationTypes.ts';
import { isSundayIn, isoWeekKey, weeklyPick } from '../_shared/weeklyPick.ts';

const DEFAULT_TIMEZONE = 'Asia/Jerusalem';
const ACTIVE_STATUS = 'פעיל';

/** A balance nobody has opened in this long is money the app should mention. */
const IDLE_DAYS = 90;
/** Below this, a reminder about idle money is not worth a notification. */
const IDLE_MIN_AMOUNT = 50;
/** The monthly summary goes out in the first days of the month, once. */
const SUMMARY_WINDOW_DAYS = 3;
/** A coupon that expired within this many days is still worth mentioning. */
const EXPIRED_LOOKBACK_DAYS = 3;

const COUPON_COUNTS = [1, 10, 50, 100];

type UserRow = { id: number; public_id: string; email: string; first_name: string | null };

type PrefRow = DeliveryPrefs & { user_id: number };

type CouponRow = {
  id: number;
  public_id: string;
  user_id: number;
  company: string;
  value: number | null;
  cost: number | null;
  used_value: number | null;
  status: string | null;
  expiration: string | null;
  date_added: string | null;
  last_detail_view: string | null;
  last_code_view: string | null;
};

function isCronCall(req: Request): boolean {
  const expected = Deno.env.get('ENGAGEMENT_CRON_TOKEN') || Deno.env.get('EXPIRY_CRON_TOKEN');
  const presented = req.headers.get('x-cron-token');
  if (!expected || !presented || expected.length !== presented.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) {
    diff |= expected.charCodeAt(i) ^ presented.charCodeAt(i);
  }
  return diff === 0;
}

function prefsFor(row: PrefRow | undefined): DeliveryPrefs {
  return {
    email: row?.email ?? true,
    push: row?.push ?? true,
    in_app: row?.in_app ?? true,
    quiet_until: row?.quiet_until ?? null,
    timezone: row?.timezone || DEFAULT_TIMEZONE,
    type_channels: row?.type_channels ?? null,
  };
}

function remainingFor(coupon: CouponRow): number {
  return Math.max(0, (coupon.value || 0) - (coupon.used_value || 0));
}

function daysSince(iso: string | null): number {
  if (!iso) return Infinity;
  const time = new Date(iso).getTime();
  if (Number.isNaN(time)) return Infinity;
  return (Date.now() - time) / (1000 * 60 * 60 * 24);
}

/** The most recent time this coupon was opened, added, or spent from. */
function lastTouched(coupon: CouponRow): number {
  return Math.min(
    daysSince(coupon.date_added),
    daysSince(coupon.last_detail_view),
    daysSince(coupon.last_code_view),
  );
}

type UsageRow = {
  coupon_id: number;
  timestamp: string | null;
  used_amount: number | null;
  details: string | null;
  action: string | null;
};

type TxRow = {
  coupon_id: number;
  transaction_date: string | null;
  usage_amount: number | null;
  recharge_amount: number | null;
  location: string | null;
  source: string | null;
};

function israelDateParts(now: Date): { y: number; m: number; d: number } {
  const parts: Record<string, string> = {};
  new Intl.DateTimeFormat('en-US', {
    timeZone: DEFAULT_TIMEZONE,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
    .formatToParts(now)
    .forEach((p) => { parts[p.type] = p.value; });
  return { y: Number(parts.year), m: Number(parts.month), d: Number(parts.day) };
}

function israelYearMonth(now: Date): string {
  const { y, m } = israelDateParts(now);
  return `${y}-${String(m).padStart(2, '0')}`;
}

function isHiddenLedger(details: string): boolean {
  const lower = details.trim().toLowerCase();
  return lower.includes('multipass daily flow') || lower.includes('multipass ci flow');
}

function couponSavingsRate(c: CouponRow): number {
  const value = c.value || 0;
  const cost = c.cost || 0;
  if (value <= 0 || cost <= 0) return 0;
  return Math.max(0, value - cost) / value;
}

/** Realized net savings per Israel calendar month ("YYYY-MM"), matching the app. */
function savingsByMonthForUser(
  coupons: CouponRow[],
  usageByCoupon: Map<number, UsageRow[]>,
  txByCoupon: Map<number, TxRow[]>,
): Map<string, number> {
  const months = new Map<string, number>();
  for (const c of coupons) {
    const rate = couponSavingsRate(c);
    if (rate <= 0) continue;
    const spentTotal = Math.min(Math.max(0, c.used_value || 0), Math.max(0, c.value || 0));
    if (spentTotal <= 0.005) continue;

    const dated: Array<{ at: number; amount: number }> = [];
    for (const u of usageByCoupon.get(c.id) || []) {
      if (isHiddenLedger(u.details || u.action || '')) continue;
      const amt = Math.abs(u.used_amount || 0);
      const at = u.timestamp ? Date.parse(u.timestamp) : NaN;
      if (amt > 0 && Number.isFinite(at)) dated.push({ at, amount: amt });
    }
    for (const t of txByCoupon.get(c.id) || []) {
      if (isHiddenLedger(t.location || t.source || '')) continue;
      const amt = (t.usage_amount || 0) - (t.recharge_amount || 0);
      const at = t.transaction_date ? Date.parse(t.transaction_date) : NaN;
      if (amt > 0 && Number.isFinite(at)) dated.push({ at, amount: amt });
    }
    dated.sort((a, b) => a.at - b.at);

    let left = spentTotal;
    for (const ev of dated) {
      if (left <= 0.005) break;
      const used = Math.min(ev.amount, left);
      const key = israelYearMonth(new Date(ev.at));
      months.set(key, (months.get(key) || 0) + used * rate);
      left -= used;
    }
    const added = c.date_added ? Date.parse(c.date_added) : NaN;
    if (left > 0.005 && Number.isFinite(added)) {
      const key = israelYearMonth(new Date(added));
      months.set(key, (months.get(key) || 0) + left * rate);
    }
  }
  return months;
}

Deno.serve(async (req) => {
  const cors = corsHeadersFor(req);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });

  try {
    if (!isCronCall(req) && !isServiceRoleCall(req)) {
      await requireAdminMfa(req);
    }

    const supabase = createServiceClient();

    const [{ data: users }, { data: prefRows }] = await Promise.all([
      supabase.from('users').select('id, public_id, email, first_name'),
      supabase.from('notification_preferences')
        .select('user_id, email, push, in_app, quiet_until, timezone, type_channels'),
    ]);

    if (!users?.length) return jsonResponse({ users: 0, sent: 0 });

    const prefsByUser = new Map<number, PrefRow>(
      ((prefRows as PrefRow[]) || []).map((row) => [row.user_id, row]),
    );

    const userIds = (users as UserRow[]).map((user) => user.id);

    const [{ data: coupons }, { data: subscriptions }] = await Promise.all([
      supabase.from('coupon')
        .select('id, public_id, user_id, company, value, cost, used_value, status, expiration, date_added, last_detail_view, last_code_view')
        .is('deleted_at', null)
        .in('user_id', userIds),
      supabase.from('push_subscriptions')
        .select('endpoint, subscription, kind, expo_token, user_id')
        .in('user_id', userIds),
    ]);

    const now = new Date();
    const israelNow = israelDateParts(now);
    const summaryDue = israelNow.d <= SUMMARY_WINDOW_DAYS;
    const prevDate = new Date(Date.UTC(israelNow.y, israelNow.m - 2, 1));
    const prevYear = prevDate.getUTCFullYear();
    const prevMonth0 = prevDate.getUTCMonth();
    const prevYm = `${prevYear}-${String(prevMonth0 + 1).padStart(2, '0')}`;

    const usageByCoupon = new Map<number, UsageRow[]>();
    const txByCoupon = new Map<number, TxRow[]>();
    if (summaryDue && coupons?.length) {
      const couponIds = (coupons as CouponRow[])
        .filter((c) => couponSavingsRate(c) > 0 && (c.used_value || 0) > 0)
        .map((c) => c.id);
      if (couponIds.length > 0) {
        const [{ data: usageRows }, { data: txRows }] = await Promise.all([
          supabase.from('coupon_usage').select('coupon_id, timestamp, used_amount, details, action').in('coupon_id', couponIds),
          supabase.from('coupon_transaction').select('coupon_id, transaction_date, usage_amount, recharge_amount, location, source').in('coupon_id', couponIds),
        ]);
        for (const u of ((usageRows as UsageRow[]) || [])) {
          const list = usageByCoupon.get(u.coupon_id) || [];
          list.push(u);
          usageByCoupon.set(u.coupon_id, list);
        }
        for (const t of ((txRows as TxRow[]) || [])) {
          const list = txByCoupon.get(t.coupon_id) || [];
          list.push(t);
          txByCoupon.set(t.coupon_id, list);
        }
      }
    }

    const couponsByUser = new Map<number, CouponRow[]>();
    for (const coupon of ((coupons as CouponRow[]) || [])) {
      const list = couponsByUser.get(coupon.user_id) || [];
      list.push(coupon);
      couponsByUser.set(coupon.user_id, list);
    }

    const subsByUser = new Map<number, PushSubscriptionRow[]>();
    for (const row of ((subscriptions || []) as Array<PushSubscriptionRow & { user_id: number }>)) {
      const list = subsByUser.get(row.user_id) || [];
      list.push(row);
      subsByUser.set(row.user_id, list);
    }

    const sent: Record<string, number> = {
      monthly_summary: 0, idle_money: 0,
      coupon_milestone: 0, expired_unused: 0, weekly_pick: 0,
    };

    for (const user of users as UserRow[]) {
      const userCoupons = couponsByUser.get(user.id) || [];
      if (!userCoupons.length) continue;

      const deliveryUser: DeliveryUser = {
        id: user.id, public_id: user.public_id, email: user.email, first_name: user.first_name,
      };
      const prefs = prefsFor(prefsByUser.get(user.id));
      const subscriptions = subsByUser.get(user.id) || [];
      const send = (
        type: Parameters<typeof deliver>[1]['type'],
        payload: Record<string, any>,
        dedupeKey: string,
        highlight?: string,
        ctaLabel?: string,
      ) => deliver(supabase, {
        user: deliveryUser, prefs, type, payload, dedupeKey, subscriptions,
        highlight: highlight ?? null, ctaLabel: ctaLabel ?? null,
      });

      // 1. Last month, if there was anything saved.
      if (summaryDue) {
        const monthlyMap = savingsByMonthForUser(userCoupons, usageByCoupon, txByCoupon);
        const amount = Math.round(monthlyMap.get(prevYm) || 0);
        if (amount > 0) {
          const allValues = [...monthlyMap.values()];
          const isBest = allValues.every((value) => Math.round(value) <= amount);
          const result = await send(
            'monthly_summary',
            { year: prevYear, month: prevMonth0, amount, isBest },
            prevYm,
            `${monthName(prevMonth0)}: ${money(amount)}`,
            'לסיכום החודשי',
          );
          if (result.in_app || result.push || result.email) sent.monthly_summary += 1;
        }
      }

      // 2. Balance nobody has looked at in a season.
      const idle = userCoupons.filter((coupon) =>
        coupon.status === ACTIVE_STATUS
        && remainingFor(coupon) > 0
        && lastTouched(coupon) >= IDLE_DAYS
      );
      const idleAmount = idle.reduce((sum, coupon) => sum + remainingFor(coupon), 0);
      if (idleAmount >= IDLE_MIN_AMOUNT) {
        // Monthly at most: the money stays idle, and saying so every day is how
        // a useful reminder turns into something people mute.
        const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        const result = await send(
          'idle_money',
          {
            amount: idleAmount,
            months: Math.floor(IDLE_DAYS / 30),
            couponIds: idle.map((coupon) => coupon.public_id),
          },
          monthKey,
          money(idleAmount),
          'לארנק שלי',
        );
        if (result.in_app || result.push || result.email) sent.idle_money += 1;
      }

      // 3. Wallet size crossing a round number.
      const reachedCount = COUPON_COUNTS.filter((count) => userCoupons.length >= count);
      const highestCount = reachedCount[reachedCount.length - 1];
      if (highestCount) {
        const result = await send(
          'coupon_milestone', { count: highestCount }, String(highestCount),
          undefined, 'לארנק שלי',
        );
        if (result.in_app || result.push || result.email) sent.coupon_milestone += 1;
      }

      // 4. A coupon that ran out with money still on it. Once per coupon,
      //    ever — this is the one message that carries bad news.
      const today = new Date().toISOString().slice(0, 10);
      for (const coupon of userCoupons) {
        if (!coupon.expiration || coupon.expiration >= today) continue;
        if (daysSince(coupon.expiration) > EXPIRED_LOOKBACK_DAYS) continue;
        const remaining = remainingFor(coupon);
        if (remaining <= 0) continue;
        const result = await send(
          'expired_unused',
          { company: coupon.company, remaining },
          String(coupon.id),
          money(remaining),
          'לכוונון התזכורות',
        );
        if (result.in_app || result.push || result.email) sent.expired_unused += 1;
      }

      // 5. On the user's Sunday, the coupon to start the week with. The pick
      //    is arithmetic (weeklyPick.ts); the model only words it. Keyed by
      //    ISO week, so the hourly runs after the first one are free.
      if (isSundayIn(prefs.timezone || DEFAULT_TIMEZONE, now)) {
        const pick = weeklyPick(userCoupons, now);
        if (pick) {
          const result = await send(
            'weekly_pick',
            {
              company: pick.coupon.company,
              remaining: pick.remaining,
              daysLeft: pick.daysLeft,
              others: pick.others,
              couponPublicId: pick.coupon.public_id,
            },
            isoWeekKey(now),
            money(pick.remaining),
            'לקופון',
          );
          if (result.in_app || result.push || result.email) sent.weekly_pick += 1;
        }
      }
    }

    return jsonResponse({ users: users.length, sent });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message === 'UNAUTHENTICATED') return jsonResponse({ error: message }, 401);
    if (message === 'FORBIDDEN') return jsonResponse({ error: message }, 403);
    console.error('[send-engagement-alerts] fatal:', err);
    return jsonResponse({ error: 'internal error' }, 500);
  }
});
