// The Expo half of push, on its own so a function that only sends the silent
// widget refresh does not load `web-push`. The vault is on the launch path and
// runs from cold: everything it imports is time in front of the wallet.
// deno-lint-ignore-file no-explicit-any
import { safeFetch } from './ssrf.ts';

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

export type PushSendStats = {
  total: number;
  sent: number;
  failed: number;
  removed: number;
};

export async function dispatchExpoMessages(
  supabase: any,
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

/**
 * Best-effort silent background push to refresh native home-screen widgets
 * without showing an alert banner to the user.
 */
export async function sendSilentWalletSyncPush(
  supabase: any,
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

    const rows = (data || []) as Array<{ expo_token?: string | null }>;
    const tokens = Array.from(
      new Set(
        rows
          .map((row) => row.expo_token?.trim())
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
 * Lets the response go out while `task` finishes. Expo can take seconds to
 * answer, and the person who saved a coupon has nothing to gain from waiting
 * for their own widget to hear about it. `waitUntil` keeps the worker alive;
 * where the runtime does not offer it, the task is awaited as before.
 */
export async function afterResponse(task: Promise<unknown>): Promise<void> {
  const settled = task.catch((error) => {
    console.error('[push] background task failed:', error);
  });
  const runtime = (globalThis as any).EdgeRuntime;
  if (typeof runtime?.waitUntil === 'function') {
    runtime.waitUntil(settled);
    return;
  }
  await settled;
}
