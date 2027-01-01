// Notifications that go out together buzz once.
//
// Two things happen at nine on the first of a month: the summary is ready and a
// coupon finishes. Until now each one called the push transport on its own, so a
// phone that had been quiet all week got two banners a second apart, both of
// them saying "open the app". The banner is not the message — the app is — so
// the batch is what should be delivered: one push that says something arrived,
// and a screen behind it that shows what.
//
// This module is that batch. A sender writes its line into
// `notification_push_queue` and asks for a flush a few seconds later; anything
// that arrived in the meantime is claimed by the same flush and leaves as one
// banner. The claim is an `UPDATE ... WHERE claimed_at IS NULL`, which Postgres
// runs atomically per row: two flushes racing for the same user cannot both
// send, because the loser's update matches nothing.

import { afterResponse } from './expoPush.ts';
import { iconFields, sendPushToRows, type PushSubscriptionRow } from './push.ts';
import { rtlText } from './rtlText.ts';
import type { NotificationIconKey } from './notificationIcons.ts';

/** Default window a push waits for the rest of its batch. */
export const DEFAULT_BATCH_WINDOW_MS = 8000;

/** A delivery ledger the batch is responsible for settling when it goes out. */
export type PushSettlement = {
  table: 'coupon_alerts';
  coupon_ids: number[];
  window_days: number;
  channel: string;
};

/** The row a sender hands to the queue. Text is plain; layout happens on send. */
export type PushQueueItem = {
  userId: number;
  type: string;
  title: string;
  body: string;
  link?: string | null;
  tag?: string | null;
  iconKey?: NotificationIconKey | null;
  /** Ledger rows that become 'sent' when this batch leaves, or are dropped if it does not. */
  settle?: PushSettlement | null;
};

export type QueuedPushRow = {
  id: number;
  type: string;
  title: string;
  body: string;
  link: string | null;
  tag: string | null;
  icon_key: string | null;
  settle: PushSettlement | null;
};

export type GroupedPush = {
  title: string;
  body: string;
  url: string;
  count: number;
  iconKey: NotificationIconKey | null;
  tag: string | null;
};

function envValue(name: string): string | undefined {
  const deno = (globalThis as { Deno?: { env?: { get(key: string): string | undefined } } }).Deno;
  if (deno?.env?.get) return deno.env.get(name);
  return (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.[name];
}

/**
 * How long a push waits for the rest of its batch.
 *
 * Long enough for the notifications a single run writes (they land within a
 * second of each other), short enough that a redemption still buzzes while the
 * person is holding the phone. `PUSH_BATCH_WINDOW_MS=0` sends immediately,
 * which is what the tests use.
 */
export function batchWindowMs(): number {
  const raw = Number(envValue('PUSH_BATCH_WINDOW_MS'));
  return Number.isFinite(raw) && raw >= 0 ? raw : DEFAULT_BATCH_WINDOW_MS;
}

/**
 * Which line leads the banner when several arrive together.
 *
 * A deadline must never be hidden behind a count, so expiry comes first, then
 * the things that just happened to the person's money, then the pleasant ones.
 * Anything unknown sits at the end rather than being dropped.
 */
const LEAD_ORDER = [
  'expiry',
  'share_received',
  'idle_money',
  'usage_recorded',
  'coupon_finished',
  'balance_updated',
  'purchase_recorded',
  'expired_unused',
  'unrecorded_usage',
  'usage_detected',
  'monthly_summary',
  'weekly_pick',
  'multipass_summary',
  'streak_at_risk',
  'challenge_received',
  'challenge_accepted',
  'quest_completed',
  'badge_unlocked',
  'level_up',
  'streak_extended',
  'challenge_completed',
];

function leadRank(type: string): number {
  const index = LEAD_ORDER.indexOf(type);
  return index === -1 ? LEAD_ORDER.length : index;
}

/** Long enough to read on a lock screen, short enough not to be cut off. */
function trimLine(text: string, max = 120): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

/**
 * One banner for the whole batch.
 *
 * A batch of one keeps its own wording — a single thing is not a digest, and
 * "1 עדכון חדש" would be a worse banner than the sentence the sender wrote.
 * From two up, the count leads and the most urgent line follows it, so the
 * banner still says what happened without listing everything.
 */
export function groupedPushCopy(rows: QueuedPushRow[], userId: number): GroupedPush | null {
  if (rows.length === 0) return null;

  const ordered = [...rows].sort((a, b) => leadRank(a.type) - leadRank(b.type) || a.id - b.id);
  const lead = ordered[0];
  const leadIcon = (lead.icon_key as NotificationIconKey | null) || null;

  if (ordered.length === 1) {
    return {
      title: lead.title,
      body: lead.body,
      url: lead.link || '/notifications',
      count: 1,
      iconKey: leadIcon,
      // A single push keeps the sender's own tag, so two uses of one coupon
      // replace each other in the shade exactly as they did before.
      tag: lead.tag || `updates-${userId}`,
    };
  }

  const count = ordered.length;
  const leadText = trimLine(lead.body || lead.title);
  const body = count === 2
    ? `${leadText} · ${trimLine(ordered[1].body || ordered[1].title)}`
    : `${leadText} · ועוד ${count - 1}`;

  return {
    // Five is where a number stops being information and starts being noise.
    title: count >= 5 ? `${count} דברים חדשים בארנק` : `${count} עדכונים חדשים`,
    body,
    url: '/notifications',
    count,
    iconKey: leadIcon,
    tag: `updates-${userId}`,
  };
}

/** Add one line to the batch waiting for this user. */
export async function queuePush(supabase: any, item: PushQueueItem): Promise<boolean> {
  const { error } = await supabase.from('notification_push_queue').insert({
    user_id: item.userId,
    type: item.type,
    title: item.title,
    body: item.body,
    link: item.link || null,
    tag: item.tag || null,
    icon_key: item.iconKey || null,
    settle: item.settle || null,
  });
  if (error) {
    console.error('[push-batch] queue insert failed:', error.message);
    return false;
  }
  return true;
}

/**
 * Take everything waiting for this user, all at once.
 *
 * The update is the lock: rows another flush already claimed do not match
 * `claimed_at is null`, so this returns only what is still free.
 */
async function claimBatch(supabase: any, userId: number): Promise<QueuedPushRow[]> {
  const { data, error } = await supabase
    .from('notification_push_queue')
    .update({ claimed_at: new Date().toISOString() })
    .eq('user_id', userId)
    .is('claimed_at', null)
    .select('id, type, title, body, link, tag, icon_key, settle');

  if (error) {
    console.error('[push-batch] claim failed:', error.message);
    return [];
  }
  return (data || []) as QueuedPushRow[];
}

/** How many things are waiting in the app, for the icon badge. */
async function unreadCount(supabase: any, userId: number): Promise<number> {
  // `not is true` rather than `eq false`: rows written before these flags were
  // set carry null, and null is unread, not hidden.
  const { count, error } = await supabase
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .not('hide_from_view', 'is', true)
    .not('viewed', 'is', true);
  if (error) return 0;
  return Math.min(Number(count) || 0, 99);
}

/**
 * Settle the delivery ledgers this batch carried.
 *
 * Same two outcomes the sender used to apply itself: a batch that went out
 * marks its claims 'sent'; one that did not drops them, so the next run of the
 * job that owns them claims them again.
 */
async function settleLedgers(
  supabase: any,
  rows: QueuedPushRow[],
  delivered: boolean,
): Promise<void> {
  const ledgers = rows
    .map((row) => row.settle)
    .filter((settle): settle is PushSettlement => Boolean(settle?.coupon_ids?.length));
  for (const ledger of ledgers) {
    if (ledger.table !== 'coupon_alerts') continue;
    const query = delivered
      ? supabase.from('coupon_alerts')
          .update({ status: 'sent', sent_at: new Date().toISOString() })
          .eq('status', 'pending')
          .eq('window_days', ledger.window_days)
          .eq('channel', ledger.channel)
          .in('coupon_id', ledger.coupon_ids)
      : supabase.from('coupon_alerts')
          .delete()
          .eq('status', 'pending')
          .eq('window_days', ledger.window_days)
          .eq('channel', ledger.channel)
          .in('coupon_id', ledger.coupon_ids);
    const { error } = await query;
    if (error) console.error('[push-batch] ledger settle failed:', error.message);
  }
}

async function settle(supabase: any, rows: QueuedPushRow[], delivered: boolean): Promise<void> {
  const ids = rows.map((row) => row.id);
  if (ids.length === 0) return;
  await settleLedgers(supabase, rows, delivered);
  if (!delivered) {
    // Nothing went out. Hand the rows back rather than losing them, so the next
    // notification for this user carries them instead of starting a new batch.
    const { error } = await supabase
      .from('notification_push_queue')
      .update({ claimed_at: null })
      .in('id', ids);
    if (error) console.error('[push-batch] release failed:', error.message);
    return;
  }
  const { error } = await supabase.from('notification_push_queue').delete().in('id', ids);
  if (error) console.error('[push-batch] settle failed:', error.message);
}

/**
 * Send whatever is waiting for this user as one banner, and return how many
 * messages left. Nothing waiting means nothing sent.
 */
export async function flushPushBatch(
  supabase: any,
  userId: number,
  subscriptions: PushSubscriptionRow[],
): Promise<number> {
  const claimed = await claimBatch(supabase, userId);
  if (claimed.length === 0) return 0;
  if (subscriptions.length === 0) {
    // No device to buzz. Drop the batch instead of letting it pile up and ride
    // along with a later push as stale news.
    await settle(supabase, claimed, true);
    return 0;
  }

  const copy = groupedPushCopy(claimed, userId);
  if (!copy) return 0;

  const stats = await sendPushToRows(supabase, subscriptions, {
    title: rtlText(copy.title),
    body: rtlText(copy.body),
    url: copy.url,
    tag: copy.tag || `updates-${userId}`,
    renotify: true,
    // One thread per kind of news, so iOS stacks this app's banners under one
    // heading instead of filling Notification Center.
    threadIdentifier: copy.count === 1 && claimed[0].type === 'expiry' ? 'expiry' : 'updates',
    // The badge counts things waiting in the app, not pushes received.
    badge: await unreadCount(supabase, userId),
    // The face belongs to the line that leads the batch.
    ...iconFields(copy.iconKey || 'default'),
  });

  await settle(supabase, claimed, stats.sent > 0);
  return stats.sent;
}

/**
 * Wait out the window, then send the batch.
 *
 * The wait happens in the background — `afterResponse` keeps the worker alive
 * without holding the sender's response — so a redemption is still saved and
 * answered the moment it lands, and its banner follows a few seconds later
 * carrying whatever else arrived in the meantime.
 */
export async function schedulePushFlush(
  supabase: any,
  userId: number,
  subscriptions: PushSubscriptionRow[],
): Promise<void> {
  const windowMs = batchWindowMs();
  if (windowMs <= 0) {
    await flushPushBatch(supabase, userId, subscriptions);
    return;
  }
  await afterResponse((async () => {
    await new Promise((resolve) => setTimeout(resolve, windowMs));
    await flushPushBatch(supabase, userId, subscriptions);
  })());
}
