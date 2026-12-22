import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';
import { safeFetch } from '../_shared/ssrf.ts';
import { isPushEndpoint } from './publicUrl.ts';
import { rtlText } from './rtlText.ts';
import { notificationIconUrl, type NotificationIconKey } from './notificationIcons.ts';

const DEFAULT_SUBJECT = 'mailto:push@couponmaster.app';
const DEFAULT_PAYLOAD = {
  title: 'קופוני',
  body: 'יש עדכון חדש בארנק שלך.',
  dir: 'rtl',
  url: '/notifications',
  icon: '/pwa-192x192.png?v=kuponi-face-3',
  // The badge is masked to a monochrome glyph by the browser; the silhouette
  // keeps the Kuponi face readable where the full-colour icon flattens.
  badge: '/notification-badge.png',
  tag: 'coupon-master-update',
  requireInteraction: false,
  renotify: false,
};

/**
 * The fields that put a Kuponi face on a banner. `icon` is what the PWA shows;
 * a face not drawn yet leaves it out, and the service worker keeps the app
 * icon. `iconKey` travels to native devices for the iOS extension to pick up.
 */
export function iconFields(key: NotificationIconKey): { icon?: string; iconKey: NotificationIconKey } {
  const icon = notificationIconUrl(key);
  return icon ? { icon, iconKey: key } : { iconKey: key };
}

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

type PushConfigRow = {
  id: number;
  vapid_public_key: string;
  vapid_private_key: string;
  vapid_subject: string;
};

export type PushSubscriptionRow = {
  endpoint: string;
  subscription: Record<string, unknown> | null;
  kind?: 'web' | 'expo';
  expo_token?: string | null;
};

export type PushSendStats = {
  total: number;
  sent: number;
  failed: number;
  removed: number;
};

export function createServiceClient() {
  return createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  );
}

export async function getOrCreatePushConfig(
  supabase: ReturnType<typeof createServiceClient>
): Promise<PushConfigRow> {
  const { data, error } = await supabase
    .from('push_system_config')
    .select('id, vapid_public_key, vapid_private_key, vapid_subject')
    .eq('id', 1)
    .maybeSingle();

  if (error) throw new Error(`Failed to load push config: ${error.message}`);
  if (data?.vapid_public_key && data?.vapid_private_key) {
    return data as PushConfigRow;
  }

  const generated = webpush.generateVAPIDKeys();
  const row: PushConfigRow = {
    id: 1,
    vapid_public_key: generated.publicKey,
    vapid_private_key: generated.privateKey,
    vapid_subject: DEFAULT_SUBJECT,
  };

  const { error: upsertError } = await supabase
    .from('push_system_config')
    .upsert(row, { onConflict: 'id' });
  if (upsertError) {
    throw new Error(`Failed to initialize push config: ${upsertError.message}`);
  }

  return row;
}

async function sendWebPush(
  supabase: ReturnType<typeof createServiceClient>,
  rows: PushSubscriptionRow[],
  payload: Record<string, unknown>
): Promise<PushSendStats> {
  if (rows.length === 0) {
    return { total: 0, sent: 0, failed: 0, removed: 0 };
  }

  const config = await getOrCreatePushConfig(supabase);
  webpush.setVapidDetails(
    config.vapid_subject || DEFAULT_SUBJECT,
    config.vapid_public_key,
    config.vapid_private_key
  );

  const serializedPayload = JSON.stringify({
    ...DEFAULT_PAYLOAD,
    ...payload,
    sentAt: new Date().toISOString(),
  });

  let sent = 0;
  let failed = 0;
  const staleEndpoints: string[] = [];

  for (const row of rows) {
    // `subscription.endpoint` is what gets called, not the `endpoint` column.
    if (!row.subscription || !isPushEndpoint(row.subscription.endpoint)) {
      failed += 1;
      continue;
    }
    try {
      await webpush.sendNotification(row.subscription as any, serializedPayload, { TTL: 300 });
      sent += 1;
    } catch (error: any) {
      failed += 1;
      const code = error?.statusCode;
      if (code === 404 || code === 410) {
        staleEndpoints.push(row.endpoint);
      } else {
        console.error('[push] web send error:', code, error?.message || String(error));
      }
    }
  }

  if (staleEndpoints.length > 0) {
    await supabase.from('push_subscriptions').delete().in('endpoint', staleEndpoints);
  }

  return { total: rows.length, sent, failed, removed: staleEndpoints.length };
}

async function dispatchExpoMessages(
  supabase: ReturnType<typeof createServiceClient>,
  messages: Array<Record<string, unknown> & { to: string }>,
  totalRows: number,
): Promise<PushSendStats> {
  if (messages.length === 0) {
    return { total: totalRows, sent: 0, failed: totalRows, removed: 0 };
  }

  try {
    const resp = await safeFetch(EXPO_PUSH_URL, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
      },
      body: JSON.stringify(messages),
      signal: AbortSignal.timeout(4000),
    });

    if (!resp.ok) {
      const text = await resp.text().catch(() => '');
      console.error('[push] expo send error:', resp.status, text);
      return { total: messages.length, sent: 0, failed: messages.length, removed: 0 };
    }

    const data = await resp.json();
    const tickets: Array<{ status?: string; details?: { error?: string } }> =
      data?.data || [];

    let sent = 0;
    let failed = 0;
    const staleEndpoints: string[] = [];

    tickets.forEach((ticket, index) => {
      if (ticket?.status === 'ok') {
        sent += 1;
        return;
      }
      failed += 1;
      const reason = ticket?.details?.error;
      console.error('[push] expo ticket error:', reason);
      // Uninstalled app or a token Expo has retired. Web push prunes these on
      // 404/410; do the same here so the table does not fill with dead rows.
      if (reason === 'DeviceNotRegistered' && messages[index]?.to) {
        staleEndpoints.push(`expo:${messages[index].to}`);
      }
    });

    if (staleEndpoints.length > 0) {
      await supabase.from('push_subscriptions').delete().in('endpoint', staleEndpoints);
    }

    return { total: messages.length, sent, failed, removed: staleEndpoints.length };
  } catch (error) {
    console.error('[push] expo dispatch failed:', error);
    return { total: messages.length, sent: 0, failed: messages.length, removed: 0 };
  }
}

async function sendExpoPush(
  supabase: ReturnType<typeof createServiceClient>,
  rows: PushSubscriptionRow[],
  payload: Record<string, unknown>
): Promise<PushSendStats> {
  const tokens = rows
    .map((row) => row.expo_token)
    .filter((token): token is string => Boolean(token && token.trim()));

  if (tokens.length === 0) {
    return { total: rows.length, sent: 0, failed: rows.length, removed: 0 };
  }

  const title = String(payload.title || DEFAULT_PAYLOAD.title);
  const body = String(payload.body || DEFAULT_PAYLOAD.body);
  const url = String(payload.url || DEFAULT_PAYLOAD.url);
  const iconKey = typeof payload.iconKey === 'string' ? payload.iconKey : undefined;
  // Android draws `richContent.image` beside the text on its own. It must be
  // absolute, and it is served with the PWA, so no base URL means no image.
  const appBase = (Deno.env.get('APP_BASE_URL') || '').replace(/\/+$/, '');
  const image = appBase && typeof payload.icon === 'string' && payload.icon.startsWith('/')
    ? `${appBase}${payload.icon}`
    : undefined;

  const messages = tokens.map((to) => ({
    to,
    title,
    body,
    data: iconKey ? { url, iconKey } : { url },
    ...(image ? { richContent: { image } } : {}),
    sound: 'default',
    _contentAvailable: true,
    priority: 'high',
  }));

  return dispatchExpoMessages(supabase, messages, rows.length);
}

/**
 * Best-effort silent background push to refresh native home-screen widgets
 * without showing an alert banner to the user.
 */
export async function sendSilentWalletSyncPush(
  supabase: ReturnType<typeof createServiceClient>,
  userIds: number | number[],
): Promise<PushSendStats> {
  const ids = Array.from(new Set(Array.isArray(userIds) ? userIds : [userIds])).filter(
    (id) => Number.isSafeInteger(id) && id > 0,
  );
  if (ids.length === 0) {
    return { total: 0, sent: 0, failed: 0, removed: 0 };
  }

  try {
    const { data, error } = await supabase
      .from('push_subscriptions')
      .select('expo_token')
      .in('user_id', ids)
      .eq('kind', 'expo');

    if (error) {
      console.error('[push] silent sync subscription lookup failed:', error.message);
      return { total: 0, sent: 0, failed: 0, removed: 0 };
    }

    const tokens = Array.from(
      new Set(
        (data || [])
          .map((row: { expo_token?: string | null }) => row.expo_token?.trim())
          .filter((token): token is string => Boolean(token)),
      ),
    );
    if (tokens.length === 0) {
      return { total: 0, sent: 0, failed: 0, removed: 0 };
    }

    const messages = tokens.map((to) => ({
      to,
      data: { type: 'wallet-sync' },
      _contentAvailable: true,
      priority: 'high',
    }));

    return await dispatchExpoMessages(supabase, messages, tokens.length);
  } catch (error) {
    console.error('[push] silent sync failed:', error);
    return { total: 0, sent: 0, failed: 0, removed: 0 };
  }
}

/**
 * Dispatch a single payload to both Web Push and Expo tokens. Web rows require
 * `subscription`; Expo rows require `expo_token`. Stale web endpoints are
 * removed from the table as a side effect. A channel-level failure never
 * rejects the whole dispatch — it is reported in the stats instead.
 */
export async function sendPushToRows(
  supabase: ReturnType<typeof createServiceClient>,
  rows: PushSubscriptionRow[],
  payload: Record<string, unknown>
): Promise<PushSendStats> {
  if (rows.length === 0) {
    return { total: 0, sent: 0, failed: 0, removed: 0 };
  }

  // Every banner text passes through here on its way to iOS, Android and the
  // PWA, and none of those platforms lets the app control the layout of the
  // string it is handed. Laid out once, at the last point before it leaves, so
  // no caller can forget. rtlText is idempotent — text a caller already marked
  // is re-marked, not double-marked.
  const laidOut = {
    ...payload,
    ...(payload.title ? { title: rtlText(String(payload.title)) } : {}),
    ...(payload.body ? { body: rtlText(String(payload.body)) } : {}),
  };

  const webRows = rows.filter((row) => row.kind !== 'expo');
  const expoRows = rows.filter((row) => row.kind === 'expo');

  const [webStats, expoStats] = await Promise.all([
    sendWebPush(supabase, webRows, laidOut),
    sendExpoPush(supabase, expoRows, laidOut),
  ]);

  return {
    total: rows.length,
    sent: webStats.sent + expoStats.sent,
    failed: webStats.failed + expoStats.failed,
    removed: webStats.removed + expoStats.removed,
  };
}

/**
 * Convenience helper for a whole user: loads every subscription for the user
 * (both kinds) and sends the payload through the right channel.
 */
export async function sendPushToUser(
  supabase: ReturnType<typeof createServiceClient>,
  userId: number,
  payload: Record<string, unknown>
): Promise<PushSendStats> {
  const { data, error } = await supabase
    .from('push_subscriptions')
    .select('endpoint, subscription, kind, expo_token')
    .eq('user_id', userId);

  if (error) throw new Error(`Failed to load push subscriptions: ${error.message}`);

  return sendPushToRows(supabase, (data || []) as PushSubscriptionRow[], payload);
}
