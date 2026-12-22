// Supabase Edge Function: notify-event
//
// The notifications that follow from something a person just did, rather than
// from a nightly sweep of their coupons:
//
//   share_received   someone shared a coupon with you
//   usage_recorded   a manual use or import was committed
//   coupon_finished  legacy event for older clients when a coupon is spent
//   wallet_changed   silent widget refresh only
//
// It exists because neither can be written by the client. `share_received`
// lands in *another* user's row, which no client-side policy will ever allow —
// and should not, because a client that can write another person's
// notifications can write anything into them. `coupon_finished` could be
// written by its own owner, but then the text and the rules for it would live
// in the app, get out of step with every other kind, and change only when
// people install an update.
//
// The client reports the event. The server checks ownership (and, for a new
// usage notification, its saved receipt) before deciding what to send.
//
// Env vars: as send-engagement-alerts.

import { plainName } from '../_shared/untrusted.ts';
import { corsHeadersFor, jsonResponse } from '../_shared/cors.ts';
import { requireUser } from '../_shared/auth.ts';
import { takeLimit } from '../_shared/requestLimit.ts';
import { createServiceClient, sendSilentWalletSyncPush, type PushSubscriptionRow } from '../_shared/push.ts';
import { deliver, type DeliveryPrefs } from '../_shared/deliver.ts';
import { money } from '../_shared/notificationTypes.ts';

const DEFAULT_TIMEZONE = 'Asia/Jerusalem';
const MAX_USAGE_EVENT_AGE_MS = 24 * 60 * 60 * 1000;

type Body = {
  event?: 'share_received' | 'coupon_finished' | 'wallet_changed' | 'usage_recorded';
  couponId?: number;
  importKey?: string;
  fullyUsed?: boolean;
  /** share_received: who it was shared with. */
  recipientEmail?: string;
};

function prefsFor(row: any): DeliveryPrefs {
  return {
    email: row?.email ?? true,
    push: row?.push ?? true,
    in_app: row?.in_app ?? true,
    quiet_until: row?.quiet_until ?? null,
    timezone: row?.timezone || DEFAULT_TIMEZONE,
    type_channels: row?.type_channels ?? null,
  };
}

async function loadRecipient(supabase: any, userId: number) {
  const [{ data: user, error: userError }, { data: prefs, error: prefsError }, { data: subs, error: subsError }] = await Promise.all([
    supabase.from('users').select('id, public_id, email, first_name').eq('id', userId).maybeSingle(),
    supabase.from('notification_preferences')
      .select('email, push, in_app, quiet_until, timezone, type_channels')
      .eq('user_id', userId).maybeSingle(),
    supabase.from('push_subscriptions')
      .select('endpoint, subscription, kind, expo_token')
      .eq('user_id', userId),
  ]);
  if (userError || prefsError || subsError) throw userError || prefsError || subsError;
  return {
    user,
    prefs: prefsFor(prefs),
    subscriptions: (subs || []) as PushSubscriptionRow[],
  };
}

async function activeShareRecipients(supabase: ReturnType<typeof createServiceClient>, couponId: number) {
  const { data: shares } = await supabase
    .from('coupon_shares')
    .select('shared_with_user_id')
    .eq('coupon_id', couponId)
    .eq('share_type', 'shared')
    .eq('status', 'accepted')
    .gt('share_expires_at', new Date().toISOString());
  return (shares || [])
    .map((row: { shared_with_user_id: number | null }) => row.shared_with_user_id)
    .filter((id: number | null): id is number => typeof id === 'number');
}

Deno.serve(async (req) => {
  const cors = corsHeadersFor(req);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return jsonResponse({ error: 'POST_REQUIRED' }, 405);

  try {
    const caller = await requireUser(req);
    const body = (await req.json().catch(() => ({}))) as Body;
    const supabase = createServiceClient();

    if (!body.event || !body.couponId) {
      return jsonResponse({ error: 'event and couponId are required' }, 400);
    }

    // The caller's claim about the coupon is checked against the coupon, not
    // taken on trust: everything below reads from this row, not from the body.
    const { data: coupon } = await supabase
      .from('coupon')
      .select('id, public_id, user_id, company, value, cost, used_value, is_one_time')
      .eq('id', body.couponId)
      .maybeSingle();

    if (!coupon) {
      return jsonResponse({ error: 'FORBIDDEN' }, 403);
    }

    if (body.event === 'wallet_changed') {
      const recipients = await activeShareRecipients(supabase, coupon.id);
      if (coupon.user_id !== caller.id && !recipients.includes(caller.id)) {
        return jsonResponse({ error: 'FORBIDDEN' }, 403);
      }
      await sendSilentWalletSyncPush(supabase, [coupon.user_id, ...recipients]);
      return jsonResponse({ event: body.event, result: { sync: true } });
    }

    if (coupon.user_id !== caller.id) {
      return jsonResponse({ error: 'FORBIDDEN' }, 403);
    }

    if (body.event === 'coupon_finished' || body.event === 'usage_recorded') {
      const remaining = Math.max(0, (coupon.value || 0) - (coupon.used_value || 0));
      const legacy = body.event === 'coupon_finished';
      if (legacy && remaining > 0.009) return jsonResponse({ skipped: 'not-finished' });
      let usage: { id: number; total_amount: number } | null = null;
      if (!legacy) {
        const key = body.importKey;
        if (typeof key !== 'string' || key.trim().length < 8 || key.length > 256 || typeof body.fullyUsed !== 'boolean') {
          return jsonResponse({ error: 'invalid usage event' }, 400);
        }
        // This is a server-written receipt from the same transaction as the
        // usage. A coupon ID, client amount or a zero-row import is not proof.
        const { data, error } = await supabase.from('coupon_usage_imports')
          .select('id, total_amount, usage_count, created_at')
          .eq('user_id', caller.id).eq('coupon_id', coupon.id).eq('import_key', key)
          .maybeSingle();
        if (error) throw error;
        const age = data ? Date.now() - Date.parse(data.created_at) : NaN;
        if (!data || data.usage_count < 1 || !Number.isFinite(data.total_amount) || data.total_amount <= 0 ||
          !Number.isFinite(age) || age < 0 || age > MAX_USAGE_EVENT_AGE_MS) {
          return jsonResponse({ skipped: 'no-recent-usage' });
        }
        usage = data;
      }

      const finished = legacy || (body.fullyUsed === true && remaining <= 0.009);
      const saved = Math.max(0, (coupon.value || 0) - (coupon.cost || 0));
      const isOneTime = coupon.is_one_time === true;
      const recipient = await loadRecipient(supabase, caller.id);
      if (!recipient.user) return jsonResponse({ error: 'FORBIDDEN' }, 403);
      const result = await deliver(supabase, {
        user: recipient.user,
        prefs: recipient.prefs,
        subscriptions: recipient.subscriptions,
        type: finished ? 'coupon_finished' : 'usage_recorded',
        // Both message variants share the same claim. RPC replays may report a
        // newer balance, but cannot send a second alert for the same usage.
        dedupeKey: usage ? String(usage.id) : String(coupon.id),
        dedupeType: usage ? 'usage_recorded' : 'coupon_finished',
        payload: finished
          ? (isOneTime ? { company: coupon.company, isOneTime } : { company: coupon.company, saved, value: coupon.value || 0, paid: coupon.cost || 0 })
          : { company: coupon.company, amount: usage!.total_amount, couponPublicId: coupon.public_id },
        respectQuietHours: false,
        highlight: finished && !isOneTime ? money(saved) : null,
        ctaLabel: finished ? (isOneTime ? 'לארנק שלי' : 'לראות כמה חסכתי') : 'לראות את הקופון',
      });
      if (result.skipped !== 'duplicate') {
        // Keep the old partial-use widget refresh for accepted shares, without
        // widening the audience of the new visible notification.
        const shareRecipients = finished ? [] : await activeShareRecipients(supabase, coupon.id);
        await sendSilentWalletSyncPush(supabase, [caller.id, ...shareRecipients]);
      }
      return jsonResponse({ event: body.event, result });
    }

    if (body.event === 'share_received') {
      const email = body.recipientEmail?.trim().toLowerCase();
      if (!email) return jsonResponse({ error: 'recipientEmail is required' }, 400);

      const { data: recipientRow } = await supabase
        .from('users').select('id').eq('email', email).maybeSingle();
      // The invitation row is the proof. Without it any owner of any coupon
      // could mail any registered address from our sender, and the same answer
      // for "no account" and "no invitation" keeps this from being a lookup.
      const recipientId: number | null = recipientRow && recipientRow.id !== caller.id ? recipientRow.id : null;
      const { data: share } = recipientId
        ? await supabase.from('coupon_shares').select('id')
          .eq('coupon_id', coupon.id).eq('shared_by_user_id', caller.id)
          .eq('shared_with_user_id', recipientId).eq('status', 'pending')
          .gt('share_expires_at', new Date().toISOString())
          .order('id', { ascending: false }).limit(1).maybeSingle()
        : { data: null };
      const recipient = share && recipientId ? await loadRecipient(supabase, recipientId) : null;
      if (!share || !recipient?.user) return jsonResponse({ skipped: 'no-pending-share' });
      // Cancelling and re-inviting makes a new row each time.
      if (!(await takeLimit(supabase, `share:${caller.id}:${recipientId}`, 10, 24 * 60 * 60))) {
        return jsonResponse({ skipped: 'rate-limited' });
      }

      const { data: sender } = await supabase
        .from('users').select('first_name, email').eq('id', caller.id).maybeSingle();
      const fromName = plainName(sender?.first_name)
        || plainName(sender?.email?.split('@')[0])
        || 'מישהו';

      const result = await deliver(supabase, {
        user: recipient.user,
        prefs: recipient.prefs,
        subscriptions: recipient.subscriptions,
        type: 'share_received',
        payload: { fromName, company: coupon.company },
        // One invitation rings once, however many times it is reported.
        dedupeKey: `share-${share.id}`,
        respectQuietHours: false,
        ctaLabel: 'לראות את הקופון',
      });
      return jsonResponse({ event: body.event, result });
    }

    return jsonResponse({ error: 'unknown event' }, 400);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message === 'UNAUTHENTICATED') return jsonResponse({ error: message }, 401);
    if (message === 'FORBIDDEN') return jsonResponse({ error: message }, 403);
    console.error('[notify-event] fatal:', err);
    return jsonResponse({ error: 'internal error' }, 500);
  }
});
