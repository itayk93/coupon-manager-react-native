import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { getOrCreatePushConfig, createServiceClient, sendPushToRows } from '../_shared/push.ts';
import { corsHeadersFor, jsonResponse } from '../_shared/cors.ts';
import { requireUser } from '../_shared/auth.ts';
import { isPushEndpoint } from '../_shared/publicUrl.ts';
import { publicError } from '../_shared/publicError.ts';

type ServiceClient = ReturnType<typeof createServiceClient>;

/**
 * True when this endpoint already belongs to a different account. Checked before
 * an upsert, because the service client writes past RLS and the endpoint is the
 * primary key: without it a caller could take over another driver's device.
 */
async function ownedByOther(
  supabase: ServiceClient,
  endpoint: string,
  userId: number,
): Promise<boolean> {
  const { data, error } = await supabase
    .from('push_subscriptions')
    .select('user_id')
    .eq('endpoint', endpoint)
    .maybeSingle();
  if (error) throw new Error(`Subscribe ownership check failed: ${error.message}`);
  return Boolean(data && Number(data.user_id) !== Number(userId));
}

type PushSubscriptionRow = {
  endpoint: string;
  subscription: Record<string, unknown> | null;
  kind?: 'web' | 'expo';
  expo_token?: string | null;
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeadersFor(req) });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  try {
    const supabase = createServiceClient();
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || '').trim();

    if (!action) return jsonResponse({ error: 'Missing action' }, 400);

    // The VAPID public key is not a secret — it ships in every web client.
    if (action === 'public-key') {
      const config = await getOrCreatePushConfig(supabase);
      return jsonResponse({ publicKey: config.vapid_public_key });
    }

    // Every other action binds a device, or pushes, to an account. The identity
    // comes from the caller's JWT — never from the request body, which any
    // signed-in user could point at somebody else's account to receive their
    // alerts (coupon company names and balances travel in the payload).
    const user = await requireUser(req);
    const userId = user.id;
    const userEmail = user.email.toLowerCase();

    if (action === 'subscribe') {
      const subscription = body?.subscription;
      const endpoint = String(subscription?.endpoint || '');
      if (!endpoint) {
        return jsonResponse({ error: 'Missing subscription endpoint' }, 400);
      }
      // The server calls this address later, so it has to be a push service.
      if (!isPushEndpoint(endpoint)) return jsonResponse({ error: 'INVALID_ENDPOINT' }, 400);

      // What is stored here is later handed to the push service as-is.
      const keys = (subscription as { keys?: { p256dh?: unknown; auth?: unknown } } | null)?.keys;
      if (typeof keys?.p256dh !== 'string' || typeof keys?.auth !== 'string') {
        return jsonResponse({ error: 'INVALID_SUBSCRIPTION' }, 400);
      }
      if (JSON.stringify(subscription).length > 4096) {
        return jsonResponse({ error: 'SUBSCRIPTION_TOO_LARGE' }, 413);
      }

      // The row is keyed by endpoint, and the service client bypasses RLS, so an
      // upsert would silently move somebody else's device to this account.
      const existing = await ownedByOther(supabase, endpoint, userId);
      if (existing) return jsonResponse({ error: 'FORBIDDEN' }, 403);

      const { error } = await supabase.from('push_subscriptions').upsert({
        endpoint,
        subscription,
        kind: 'web',
        expo_token: null,
        user_id: userId,
        user_email: userEmail,
        platform: body?.platform || null,
        user_agent: req.headers.get('user-agent'),
        updated_at: new Date().toISOString(),
      }, { onConflict: 'endpoint' });
      if (error) throw new Error(`Subscribe failed: ${error.message}`);

      return jsonResponse({ status: 'subscribed' });
    }

    if (action === 'subscribe-expo') {
      const expoToken = String(body?.expo_token || '').trim();
      if (!expoToken) {
        return jsonResponse({ error: 'Missing expo_token' }, 400);
      }
      if (expoToken.length > 512) {
        return jsonResponse({ error: 'INVALID_EXPO_TOKEN' }, 400);
      }

      const expoEndpoint = `expo:${expoToken}`;
      const existing = await ownedByOther(supabase, expoEndpoint, userId);
      if (existing) return jsonResponse({ error: 'FORBIDDEN' }, 403);

      const { error } = await supabase.from('push_subscriptions').upsert({
        endpoint: expoEndpoint,
        subscription: null,
        kind: 'expo',
        expo_token: expoToken,
        user_id: userId,
        user_email: userEmail,
        platform: body?.platform || null,
        user_agent: req.headers.get('user-agent'),
        updated_at: new Date().toISOString(),
      }, { onConflict: 'endpoint' });
      if (error) throw new Error(`Expo subscribe failed: ${error.message}`);

      return jsonResponse({ status: 'subscribed' });
    }

    // Unsubscribe is scoped to the caller so a known endpoint cannot be used to
    // silence somebody else's device.
    if (action === 'unsubscribe' || action === 'unsubscribe-expo') {
      const endpoint = action === 'unsubscribe-expo'
        ? `expo:${String(body?.expo_token || '').trim()}`
        : String(body?.endpoint || body?.subscription?.endpoint || '');
      if (endpoint === 'expo:' || !endpoint) {
        return jsonResponse({ error: 'Missing endpoint' }, 400);
      }

      const { error } = await supabase
        .from('push_subscriptions')
        .delete()
        .eq('endpoint', endpoint)
        .eq('user_id', userId);
      if (error) throw new Error(`Unsubscribe failed: ${error.message}`);

      return jsonResponse({ status: 'unsubscribed' });
    }

    if (action === 'test-user') {
      const { data, error } = await supabase
        .from('push_subscriptions')
        .select('endpoint, subscription, kind, expo_token')
        .eq('user_id', userId);
      if (error) throw new Error(`Failed to load subscriptions: ${error.message}`);

      const stats = await sendPushToRows(
        supabase,
        (data || []) as PushSubscriptionRow[],
        body?.payload || {}
      );
      return jsonResponse({ status: 'sent', stats });
    }

    return jsonResponse({ error: `Unknown action: ${action}` }, 400);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message === 'UNAUTHENTICATED') return jsonResponse({ error: message }, 401);
    if (message === 'FORBIDDEN') return jsonResponse({ error: message }, 403);
    console.error('[push-notifications] fatal:', error);
    return jsonResponse({ error: publicError(error) }, 500);
  }
});
