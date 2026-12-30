import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { extractClientIp, requireUser } from './auth.ts';
import { publicError } from './publicError.ts';
import { revokeAppleToken } from './appleRevoke.ts';
import { isWebLink } from './untrusted.ts';
import { takeLimit } from './requestLimit.ts';
import { corsHeadersFor, jsonResponseFor } from './cors.ts';
import { decryptCouponValue, encryptCouponValue } from './encryption.ts';
import { afterResponse, sendSilentWalletSyncPush } from './expoPush.ts';

const SENSITIVE = ['code', 'description', 'buyme_coupon_url', 'strauss_coupon_url', 'xgiftcard_coupon_url', 'xtra_coupon_url', 'cvv', 'card_exp'] as const;
const WRITABLE = new Set([
  'company', ...SENSITIVE, 'value', 'cost', 'used_value', 'status', 'expiration', 'date_added',
  'is_one_time', 'purpose', 'auto_download_details', 'auto_update', 'last_scraped',
  'last_detail_view', 'last_company_view', 'last_code_view', 'show_in_widget', 'widget_display_order', 'source',
]);

// A share link lives for a day. Long enough to hand a phone to a friend,
// short enough that a link forwarded by mistake is worthless by tomorrow.
const SHARE_LINK_TTL_MS = 24 * 60 * 60 * 1000;

// How long the share itself lasts once somebody has taken it. An invitation
// mailed to an address has always been good for a month; a link is only a way
// of choosing the recipient, so a claim must not cut the share down to the
// link's 24 hours and take the coupon back the next day.
const SHARE_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

const SHARE_TOKEN_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type OpenShare = {
  id: number; coupon_id: number; shared_by_user_id: number;
  share_type: string; share_expires_at: string; sale_id: number | null;
};

async function openShareByToken(db: ReturnType<typeof admin>, token: unknown): Promise<OpenShare> {
  if (typeof token !== 'string' || !SHARE_TOKEN_PATTERN.test(token)) throw new Error('INVALID_INPUT');
  const { data, error } = await db.from('coupon_shares')
    .select('id,coupon_id,shared_by_user_id,share_type,share_expires_at,status,shared_with_user_id,sale_id')
    .eq('share_token', token).maybeSingle();
  if (error) throw error;
  // One error for "wrong token", "already taken" and "too late". Distinguishing
  // them would tell a stranger holding a guessed token what they nearly had.
  if (!data || data.status !== 'pending' || data.shared_with_user_id !== null) throw new Error('SHARE_LINK_INVALID');
  if (new Date(data.share_expires_at).getTime() <= Date.now()) throw new Error('SHARE_LINK_INVALID');
  return data as OpenShare;
}

const admin = () => createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function syncCouponStakeholders(
  db: ReturnType<typeof admin>,
  ownerId: number,
  couponIds: number[],
): Promise<void> {
  if (!couponIds.length) {
    await sendSilentWalletSyncPush(db, ownerId);
    return;
  }
  const { data: shares } = await db
    .from('coupon_shares')
    .select('shared_with_user_id')
    .in('coupon_id', couponIds)
    .eq('share_type', 'shared')
    .eq('status', 'accepted')
    .gt('share_expires_at', new Date().toISOString());
  const recipients = (shares || [])
    .map((row: { shared_with_user_id: number | null }) => row.shared_with_user_id)
    .filter((id): id is number => typeof id === 'number');
  await sendSilentWalletSyncPush(db, [ownerId, ...recipients]);
}

async function deleteStorageFolder(
  db: ReturnType<typeof admin>,
  bucket: string,
  prefix: string,
): Promise<void> {
  for (;;) {
    const { data, error } = await db.storage.from(bucket).list(prefix, { limit: 100, offset: 0 });
    if (error) throw error;
    const paths = (data || [])
      .filter((item) => item.id)
      .map((item) => `${prefix}/${item.name}`);
    if (!paths.length) return;
    const { error: removeError } = await db.storage.from(bucket).remove(paths);
    if (removeError) throw removeError;
  }
}

function profileImagePath(value: unknown): string | null {
  if (typeof value !== 'string' || !value) return null;
  if (value.startsWith('profile-image:')) return value.slice('profile-image:'.length) || null;
  try {
    const marker = '/storage/v1/object/public/profile-images/';
    const pathname = new URL(value).pathname;
    const index = pathname.indexOf(marker);
    return index < 0 ? null : decodeURIComponent(pathname.slice(index + marker.length)) || null;
  } catch {
    return null;
  }
}

async function decryptCoupon<T extends Record<string, unknown>>(coupon: T): Promise<T> {
  const result: Record<string, unknown> = { ...coupon };
  await Promise.all(SENSITIVE.map(async (field) => {
    const value = result[field];
    if (typeof value === 'string' && value) result[field] = await decryptCouponValue(value);
  }));
  return result as T;
}

async function encryptedInput(input: unknown): Promise<Record<string, unknown>> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('INVALID_INPUT');
  const result: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(input)) {
    if (!WRITABLE.has(field)) continue;
    if (field.endsWith('_coupon_url') && typeof value === 'string' && !isWebLink(value)) throw new Error('INVALID_URL');
    result[field] = SENSITIVE.includes(field as typeof SENSITIVE[number]) && typeof value === 'string' && value
      ? await encryptCouponValue(value)
      : value;
  }
  return result;
}

function assertId(value: unknown): number {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('INVALID_INPUT');
  return id;
}

function publicId(value: unknown): string | null {
  const id = typeof value === 'string' ? value.trim() : '';
  return /^cpn_[0-9a-f]{20}$/.test(id) ? id : null;
}

function assertIds(value: unknown): number[] {
  const list = Array.isArray(value) ? value : [value];
  const ids = list.map(assertId);
  if (!ids.length || ids.length > 200) throw new Error('INVALID_INPUT');
  return Array.from(new Set(ids));
}

function saleInput(value: unknown): { salePrice: number; buyerName: string | null; buyerPhone: string | null; buyerEmail: string | null } | null {
  if (value == null) return null;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('INVALID_SALE_INPUT');
  const row = value as Record<string, unknown>;
  const salePrice = Number(row.salePrice);
  const buyerName = String(row.buyerName || '').trim() || null;
  const buyerPhone = String(row.buyerPhone || '').trim() || null;
  const buyerEmail = String(row.buyerEmail || '').trim().toLowerCase() || null;
  if (row.salePrice == null || row.salePrice === '' || !Number.isFinite(salePrice) || salePrice < 0
    || (buyerEmail && !/^\S+@\S+\.\S+$/.test(buyerEmail))) throw new Error('INVALID_SALE_INPUT');
  return { salePrice, buyerName, buyerPhone, buyerEmail };
}

async function createPendingSale(db: ReturnType<typeof admin>, userId: number, couponId: number, sale: ReturnType<typeof saleInput>): Promise<number | null> {
  if (!sale) return null;
  const { data: coupon, error: couponError } = await db.from('coupon')
    .select('id,company,description,value,cost,used_value,expiration').eq('id', couponId).eq('user_id', userId).is('deleted_at', null).single();
  if (couponError) throw couponError;
  // The ledger keeps what the seller would have read on the coupon, not the
  // ciphertext the description is stored as.
  const decrypted = await decryptCoupon(coupon as Record<string, unknown>);
  const { data, error } = await db.from('coupon_sales').insert({
    coupon_id: coupon.id, seller_user_id: userId, sale_type: 'transfer', status: 'pending',
    buyer_name: sale.buyerName, buyer_phone: sale.buyerPhone,
    buyer_email: sale.buyerEmail, sale_price: sale.salePrice,
    coupon_value_snapshot: coupon.value, coupon_cost_snapshot: coupon.cost,
    coupon_used_value_snapshot: coupon.used_value, company_snapshot: coupon.company,
    description_snapshot: typeof decrypted.description === 'string' ? decrypted.description : null,
    expiration_snapshot: snapshotDate(coupon.expiration),
  }).select('id').single();
  if (error) {
    // One open sale per coupon, so a coupon that is already being sold or was
    // sold before cannot carry a second one. That is a state the person can
    // understand, not a server fault.
    if ((error as { code?: string }).code === '23505') throw new Error('SALE_ALREADY_EXISTS');
    throw error;
  }
  return data.id;
}

// coupon.expiration is a varchar holding an ISO date, an empty string or a
// value the app never normalised. coupon_sales.expiration_snapshot is a real
// date and Postgres rejects '' instead of reading it as absent.
function snapshotDate(value: unknown): string | null {
  const raw = typeof value === 'string' ? value.trim().slice(0, 10) : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  return Number.isNaN(Date.parse(`${raw}T00:00:00Z`)) ? null : raw;
}

// An invitation nobody answered keeps its row pending after its own expiry.
// Left alone it blocks a second invitation to the same address and holds a
// pending sale that a coupon is only allowed one of.
async function expireStaleShares(db: ReturnType<typeof admin>, userId: number, couponId: number): Promise<void> {
  const now = new Date().toISOString();
  const { data, error } = await db.from('coupon_shares')
    .update({ status: 'revoked', revoked_at: now })
    .eq('coupon_id', couponId).eq('shared_by_user_id', userId)
    .eq('status', 'pending').lte('share_expires_at', now).select('sale_id');
  if (error) throw error;
  const saleIds = (data || []).map((row) => row.sale_id).filter((id): id is number => typeof id === 'number');
  if (!saleIds.length) return;
  const { error: saleError } = await db.from('coupon_sales')
    .update({ status: 'cancelled', updated_at: now }).in('id', saleIds).eq('status', 'pending');
  if (saleError) throw saleError;
}

export async function handleCouponVault(req: Request, readActor?: Awaited<ReturnType<typeof requireUser>>): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeadersFor(req) });
  try {
    const user = readActor ?? await requireUser(req);
    const body = await req.json();
    if (readActor && !['list','get','list_deleted','list_sales','shared_with_me','my_shares','share_link_preview'].includes(body.action)) throw new Error('FORBIDDEN');
    const db = admin();

    if (body.action === 'list') {
      // Two independent reads, and the wallet at launch waits for both.
      const [{ data: owned, error: ownedError }, { data: sharedRows, error: sharedError }] = await Promise.all([
        db.from('coupon').select('*').eq('user_id', user.id).is('deleted_at', null).neq('status', 'נמכר'),
        db
          .from('coupon_shares')
          .select('coupon:coupon_id(*)')
          .eq('shared_with_user_id', user.id)
          .eq('share_type', 'shared')
          .eq('status', 'accepted')
          .gt('share_expires_at', new Date().toISOString()),
      ]);
      if (ownedError) throw ownedError;
      if (sharedError) throw sharedError;

      const byId = new Map<number, Record<string, unknown>>();
      for (const coupon of owned || []) byId.set(coupon.id, { ...coupon, is_shared_with_me: false });
      for (const row of (readActor ? [] : sharedRows) || []) {
        const relatedCoupon = Array.isArray(row.coupon) ? row.coupon[0] : row.coupon;
        const coupon = relatedCoupon as unknown as Record<string, unknown> | null;
        // The owner may have moved a shared coupon to their trash.
        if (coupon && typeof coupon.id === 'number' && !coupon.deleted_at && !byId.has(coupon.id)) {
          byId.set(coupon.id, { ...coupon, is_shared_with_me: true });
        }
      }

      const coupons = Array.from(byId.values()).sort((a, b) =>
        String(b.date_added || '').localeCompare(String(a.date_added || ''))
      );
      return jsonResponseFor(req, { data: await Promise.all(coupons.map(decryptCoupon)) });
    }
    if (body.action === 'get') {
      const opaqueId = publicId(body.publicId);
      const query = db.from('coupon').select('*');
      const { data, error } = opaqueId
        ? await query.eq('public_id', opaqueId).maybeSingle()
        : await query.eq('id', assertId(body.id)).maybeSingle();
      if (error) throw error;
      if (!data) throw new Error('NOT_FOUND');
      let isSharedWithMe = false;
      if (readActor && data.user_id !== user.id) throw new Error('NOT_FOUND');
      if (data.user_id !== user.id) {
        // In the owner's trash means gone for everyone it was shared with.
        if (data.deleted_at) throw new Error('NOT_FOUND');
        const { data: grant } = await db.from('coupon_shares').select('id')
          .eq('coupon_id', data.id).eq('shared_with_user_id', user.id)
          .eq('share_type', 'shared').eq('status', 'accepted')
          .gt('share_expires_at', new Date().toISOString()).maybeSingle();
        if (!grant) throw new Error('NOT_FOUND');
        isSharedWithMe = true;
      }
      return jsonResponseFor(req, { data: await decryptCoupon({ ...data, is_shared_with_me: isSharedWithMe }) });
    }
    if (body.action === 'create') {
      const input = await encryptedInput(body.coupon);
      if (typeof input.company !== 'string' || !input.company.trim() || typeof input.code !== 'string' || !input.code) throw new Error('INVALID_INPUT');
      // Optional and additive: a caller that retries a create can send the same key and
      // get the coupon it already made instead of a second one. Callers that send
      // nothing behave exactly as before.
      const opKey = typeof (body as any).idempotencyKey === 'string' && (body as any).idempotencyKey.trim()
        ? (body as any).idempotencyKey.trim().slice(0, 200)
        : null;
      const existingForKey = async () => {
        if (!opKey) return null;
        const { data } = await db.from('coupon').select('*').eq('user_id', user.id).eq('client_op_key', opKey).maybeSingle();
        return data ?? null;
      };
      const already = await existingForKey();
      if (already) return jsonResponseFor(req, { data: await decryptCoupon(already) });
      const { data, error } = await db.from('coupon').insert({ auto_update: false, ...input, user_id: user.id, ...(opKey ? { client_op_key: opKey } : {}) }).select('*').single();
      if (error) {
        // Two attempts raced past the lookup; the unique index kept one row, so answer
        // with it rather than failing the second attempt.
        if ((error as any).code === '23505' && opKey) {
          const raced = await existingForKey();
          if (raced) return jsonResponseFor(req, { data: await decryptCoupon(raced) });
        }
        throw error;
      }
      await afterResponse(sendSilentWalletSyncPush(db, user.id));
      return jsonResponseFor(req, { data: await decryptCoupon(data) }, 201);
    }
    if (body.action === 'update') {
      const id = assertId(body.id);
      const { data: owned } = await db.from('coupon').select('id').eq('id', id).eq('user_id', user.id).maybeSingle();
      if (!owned) throw new Error('NOT_FOUND');
      const input = await encryptedInput(body.updates);
      const { data, error } = await db.from('coupon').update(input).eq('id', id).eq('user_id', user.id).select('*').single();
      if (error) throw error;
      await afterResponse(syncCouponStakeholders(db, user.id, [id]));
      return jsonResponseFor(req, { data: await decryptCoupon(data) });
    }
    // Soft delete: move coupons to the "recently deleted" holding area. The
    // nightly purge_soft_deleted_coupons() job clears them after 30 days.
    if (body.action === 'soft_delete') {
      const ids = assertIds(body.ids ?? body.id);
      const { data, error } = await db.from('coupon')
        .update({ deleted_at: new Date().toISOString() })
        .in('id', ids).eq('user_id', user.id).is('deleted_at', null)
        .select('id');
      if (error) throw error;
      const changedIds = (data || []).map((r) => r.id);
      if (changedIds.length) await afterResponse(syncCouponStakeholders(db, user.id, changedIds));
      return jsonResponseFor(req, { data: { ids: changedIds } });
    }
    if (body.action === 'restore') {
      const ids = assertIds(body.ids ?? body.id);
      const { data, error } = await db.from('coupon')
        .update({ deleted_at: null })
        .in('id', ids).eq('user_id', user.id).not('deleted_at', 'is', null)
        .select('id');
      if (error) throw error;
      const changedIds = (data || []).map((r) => r.id);
      if (changedIds.length) await afterResponse(syncCouponStakeholders(db, user.id, changedIds));
      return jsonResponseFor(req, { data: { ids: changedIds } });
    }
    // Hard delete, only from the trash — a coupon still in the wallet cannot be
    // permanently removed without first soft-deleting it.
    if (body.action === 'hard_delete') {
      const ids = assertIds(body.ids ?? body.id);
      const { data, error } = await db.from('coupon')
        .delete()
        .in('id', ids).eq('user_id', user.id).not('deleted_at', 'is', null)
        .select('id');
      if (error) throw error;
      const changedIds = (data || []).map((r) => r.id);
      if (changedIds.length) await afterResponse(syncCouponStakeholders(db, user.id, changedIds));
      return jsonResponseFor(req, { data: { ids: changedIds } });
    }
    if (body.action === 'list_deleted') {
      const { data, error } = await db.from('coupon').select('*')
        .eq('user_id', user.id).not('deleted_at', 'is', null)
        .order('deleted_at', { ascending: false });
      if (error) throw error;
      return jsonResponseFor(req, { data: await Promise.all((data || []).map(decryptCoupon)) });
    }
    if (body.action === 'record_manual_sale') {
      const couponId = assertId(body.couponId);
      const sale = saleInput(body.sale);
      if (!sale) throw new Error('INVALID_SALE_INPUT');
      const callerDb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
        global: { headers: { Authorization: req.headers.get('Authorization') || '' } },
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data, error } = await callerDb.rpc('record_manual_coupon_sale', {
        p_coupon_id: couponId, p_sale_price: sale.salePrice,
        p_buyer_name: sale.buyerName, p_buyer_phone: sale.buyerPhone, p_buyer_email: sale.buyerEmail,
      });
      if (error) throw error;
      await afterResponse(syncCouponStakeholders(db, user.id, [couponId]));
      return jsonResponseFor(req, { data: { id: data } }, 201);
    }
    if (body.action === 'list_sales') {
      const { data, error } = await db.from('coupon_sales').select('*')
        .eq('seller_user_id', user.id).order('created_at', { ascending: false });
      if (error) throw error;
      const safe = (data || []).map(({ description_snapshot: _description, ...sale }) => sale);
      return jsonResponseFor(req, { data: safe });
    }
    // GDPR art. 7 / Israeli PPL — a demonstrable consent trail. Idempotent per
    // version: re-calling with the same version just refreshes the timestamp.
    if (body.action === 'record_consent') {
      const version = typeof body.version === 'string' && body.version.trim() ? body.version.trim().slice(0, 20) : '1.0';
      const extractedIp = extractClientIp(req);
      const ip = extractedIp === 'unknown' ? null : extractedIp;
      await db.from('user_consents').insert({
        user_id: user.id,
        consent_status: true,
        version,
        timestamp: new Date().toISOString(),
        ip_address: ip,
      });
      await db.from('users').update({
        privacy_consent_version: version,
        privacy_consent_at: new Date().toISOString(),
      }).eq('id', user.id);
      return jsonResponseFor(req, { data: { version } });
    }

    // GDPR art. 15 + 20 / Israeli PPL s. 13 — account data in one JSON
    // document. Coupon secrets are decrypted so the export is usable.
    if (body.action === 'export_account') {
      const ids = (await db.from('coupon').select('id').eq('user_id', user.id)).data?.map((r) => r.id) ?? [];
      const grab = async (table: string, column: string, value: unknown) => {
        const { data, error } = await db.from(table).select('*').eq(column, value);
        if (error) throw error;
        return data ?? [];
      };

      const [profile, coupons, usage, transactions, tags, activities, consents, optOuts, notifications, notifPrefs, gptUsage, referralCodes, pushSubscriptions, tourProgress, notificationEvents, couponAlerts, newsletterSendings, autoUpdateRuns, referralApplications, ownReferral, usageImports, couponSales] = await Promise.all([
        db.from('users').select('id,public_id,auth_user_id,email,first_name,last_name,gender,created_at,profile_description,profile_image,google_id,newsletter_subscription,marketing_consent_at,marketing_consent_source,marketing_consent_version,telegram_monthly_summary,allow_widget_access,push_token,privacy_consent_version,privacy_consent_at').eq('id', user.id).maybeSingle(),
        db.from('coupon').select('*').eq('user_id', user.id),
        ids.length ? db.from('coupon_usage').select('*').in('coupon_id', ids) : Promise.resolve({ data: [] }),
        ids.length ? db.from('coupon_transaction').select('*').in('coupon_id', ids) : Promise.resolve({ data: [] }),
        ids.length ? db.from('coupon_tags').select('coupon_id, tag:tag_id(name)').in('coupon_id', ids) : Promise.resolve({ data: [] }),
        grab('user_activities', 'user_id', user.id),
        grab('user_consents', 'user_id', user.id),
        grab('opt_outs', 'user_id', user.id),
        grab('notifications', 'user_id', user.id),
        grab('notification_preferences', 'user_id', user.id),
        grab('gpt_usage', 'user_id', user.id),
        grab('referral_codes', 'user_id', user.id),
        grab('push_subscriptions', 'user_id', user.id),
        grab('user_tour_progress', 'user_id', user.id),
        grab('notification_events', 'user_id', user.id),
        grab('coupon_alerts', 'user_id', user.id),
        grab('newsletter_sendings', 'user_id', user.id),
        grab('auto_update_runs', 'user_id', user.id),
        grab('referral_applications', 'user_id', user.id),
        grab('referrals', 'referred_user_id', user.id),
        grab('coupon_usage_imports', 'user_id', user.id),
        grab('coupon_sales', 'seller_user_id', user.id),
      ]);

      const shares = await db.from('coupon_shares').select('*').or(`shared_by_user_id.eq.${user.id},shared_with_user_id.eq.${user.id}`);
      let exportedProfile: Record<string, unknown> | null = profile.data
        ? { ...profile.data }
        : null;
      const imagePath = profileImagePath(exportedProfile?.profile_image);
      if (exportedProfile && imagePath) {
        const { data: signedImage, error: signedImageError } = await db.storage
          .from('profile-images').createSignedUrl(imagePath, 60 * 60);
        if (signedImageError) throw signedImageError;
        exportedProfile = {
          ...exportedProfile,
          profile_image_download_url: signedImage.signedUrl,
          profile_image_download_url_expires_in_seconds: 60 * 60,
        };
      }

      return jsonResponseFor(req, {
        data: {
          exported_at: new Date().toISOString(),
          profile: exportedProfile,
          coupons: await Promise.all((coupons.data || []).map(decryptCoupon)),
          coupon_usage: usage.data ?? [],
          coupon_transactions: transactions.data ?? [],
          coupon_tags: tags.data ?? [],
          coupon_shares: shares.data ?? [],
          activity_log: activities,
          consents,
          marketing_opt_outs: optOuts,
          notifications,
          notification_preferences: notifPrefs,
          ai_usage: gptUsage,
          referral_codes: referralCodes,
          push_subscriptions: pushSubscriptions,
          tour_progress: tourProgress,
          notification_events: notificationEvents,
          coupon_alerts: couponAlerts,
          newsletter_sendings: newsletterSendings,
          automatic_update_runs: autoUpdateRuns,
          referral_applications: referralApplications,
          referral_attribution: ownReferral,
          coupon_usage_imports: usageImports,
          coupon_sales: couponSales,
          agent_connections: (await db.from('agent_connections').select('id,label,token_prefix,scopes,consent_version,created_at,expires_at,revoked_at,last_used_at').eq('user_id', user.id)).data ?? [],
          agent_actions: await Promise.all(((await db.from('agent_actions').select('id,connection_id,action,state,created_at,expires_at,approved_at,completed_at,payload_encrypted,receipt_encrypted').eq('user_id', user.id)).data ?? []).map(async ({payload_encrypted,receipt_encrypted,...row}) => ({...row,proposal:JSON.parse(await decryptCouponValue(payload_encrypted)),receipt:receipt_encrypted?JSON.parse(await decryptCouponValue(receipt_encrypted)):null}))),
          agent_audit: await grab('agent_audit','user_id',user.id),
          agent_oauth_requests: (await db.from('agent_oauth_requests').select('id,client_id,redirect_uri,resource,scopes,approved_scopes,consent_at,consumed_at,expires_at').eq('user_id',user.id)).data ?? [],
          coupon_purchases: await grab('coupon_purchases','user_id',user.id),
        },
      });
    }

    // GDPR art. 17 / Israeli PPL s. 14 — immediate, complete erasure.
    if (body.action === 'delete_account') {
      const { data: account, error: accountError } = await db.from('users')
        .select('auth_user_id').eq('id', user.id).single();
      if (accountError) throw accountError;
      const authUserId = user.auth_user_id || account.auth_user_id;
      if (!authUserId) throw new Error('AUTH_ID_NOT_FOUND');
      if (!account.auth_user_id) {
        const { error: authLinkError } = await db.from('users')
          .update({ auth_user_id: authUserId }).eq('id', user.id);
        if (authLinkError) throw authLinkError;
      }
      // Storage objects are not database rows and do not follow SQL cascades.
      // Delete them first; a failure must not be reported as full erasure.
      await deleteStorageFolder(db, 'profile-images', authUserId);
      const { error } = await db.rpc('delete_account_data', { p_user_id: user.id });
      if (error) throw error;
      // After the erasure, so a deletion that failed leaves sign-in working.
      const appleRevoked = await revokeAppleToken(body.apple_refresh_token);
      return jsonResponseFor(req, { data: { deleted: true, apple_revoked: appleRevoked } });
    }

    if (body.action === 'shared_with_me') {
      const { data, error } = await db.from('coupon_shares').select('*, coupon:coupon_id(id,public_id,company,description,value,used_value,code,expiration,deleted_at), shared_by:shared_by_user_id(email,first_name,last_name)').eq('shared_with_user_id', user.id).in('status', ['pending', 'accepted']).gt('share_expires_at', new Date().toISOString()).order('created_at', { ascending: false });
      if (error) throw error;
      // In the owner's trash means gone here too, as in the wallet list.
      const live = (data || []).filter((share) => !share.coupon?.deleted_at);
      const hydrated = await Promise.all(live.map(async (share) => {
        const coupon = share.coupon ? await decryptCoupon(share.coupon) : null;
        // Invitation reveals its subject, not its secret. Code becomes visible
        // only after the recipient explicitly accepts.
        if (coupon && share.status === 'pending') coupon.code = null;
        return { ...share, coupon };
      }));
      return jsonResponseFor(req, { data: hydrated });
    }
    if (body.action === 'my_shares') {
      const { data, error } = await db.from('coupon_shares').select('*, coupon:coupon_id(id,user_id,company,description,value,used_value,expiration), shared_with:shared_with_user_id(email,first_name,last_name)').eq('shared_by_user_id', user.id).neq('status', 'revoked').order('created_at', { ascending: false });
      if (error) throw error;
      const hydrated = await Promise.all((data || []).map(async (share) => {
        if (!share.coupon) return { ...share, coupon: null };
        const { user_id: holder, ...coupon } = share.coupon;
        // After a transfer the list keeps what was sent and to whom; the
        // balance and notes are the new owner's.
        if (holder !== user.id) return { ...share, coupon: { id: coupon.id, company: coupon.company } };
        return { ...share, coupon: await decryptCoupon(coupon) };
      }));
      return jsonResponseFor(req, { data: hydrated });
    }
    if (body.action === 'create_share') {
      const couponId = assertId(body.couponId);
      const email = String(body.recipientEmail || '').trim().toLowerCase();
      const shareType = body.shareType === 'transfer' ? 'transfer' : body.shareType === 'shared' ? 'shared' : null;
      const sale = saleInput(body.sale);
      if (sale && shareType !== 'transfer') throw new Error('INVALID_SALE_INPUT');
      if (!/^\S+@\S+\.\S+$/.test(email) || !shareType) throw new Error('INVALID_INPUT');
      const { data: coupon } = await db.from('coupon').select('id').eq('id', couponId).eq('user_id', user.id).is('deleted_at', null).maybeSingle();
      if (!coupon) throw new Error('NOT_FOUND');
      await expireStaleShares(db, user.id, couponId);
      // The answer says whether an address is registered, which the person
      // sharing needs to know, so the number of questions is what is limited.
      if (!(await takeLimit(db, `share-lookup:${user.id}`, 40, 24 * 60 * 60))) throw new Error('RATE_LIMITED');
      const { data: target } = await db.from('users').select('id').eq('email', email).maybeSingle();
      if (!target || target.id === user.id) throw new Error('RECIPIENT_NOT_FOUND');
      const { data: existing } = await db.from('coupon_shares').select('id')
        .eq('coupon_id', couponId).eq('shared_with_user_id', target.id)
        .in('status', ['pending', 'accepted']).maybeSingle();
      if (existing) throw new Error('SHARE_ALREADY_EXISTS');
      const expires = new Date(); expires.setDate(expires.getDate() + 30);
      const saleId = await createPendingSale(db, user.id, couponId, sale);
      const { data, error } = await db.from('coupon_shares').insert({ coupon_id: couponId, shared_by_user_id: user.id, shared_with_user_id: target.id, recipient_email: email, share_type: shareType, share_token: crypto.randomUUID(), share_expires_at: expires.toISOString(), status: 'pending', created_at: new Date().toISOString(), sale_id: saleId }).select('id').single();
      if (error) {
        if (saleId) await db.from('coupon_sales').delete().eq('id', saleId).eq('seller_user_id', user.id).eq('status', 'pending');
        throw error;
      }
      if (saleId) {
        await db.from('coupon_sales').update({ share_id: data.id }).eq('id', saleId);
        await db.from('coupon').update({ sale_id: saleId }).eq('id', couponId).eq('user_id', user.id);
      }
      // Invitation and mail are one server-side workflow. Waiting here avoids
      // losing the mail when the app closes immediately after the mutation.
      let emailSent = false;
      try {
        const notificationResponse = await fetch(`${Deno.env.get('SUPABASE_URL')!}/functions/v1/notify-event`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            Authorization: req.headers.get('Authorization') || '',
          },
          body: JSON.stringify({ event: 'share_received', couponId, recipientEmail: email }),
        });
        const notification = await notificationResponse.json();
        emailSent = notificationResponse.ok && notification?.result?.email === true;
      } catch (notificationError) {
        console.error('coupon-vault invitation notification', notificationError);
      }
      return jsonResponseFor(req, { data: { ...data, emailSent } }, 201);
    }
    // An open link is a bearer credential: whoever holds the token is the
    // recipient. It is kept deliberately short-lived and single-use, because
    // unlike an email invitation it cannot be aimed at anyone in particular.
    if (body.action === 'create_share_link') {
      const couponId = assertId(body.couponId);
      const shareType = body.shareType === 'transfer' ? 'transfer' : body.shareType === 'shared' ? 'shared' : null;
      const sale = saleInput(body.sale);
      if (sale && shareType !== 'transfer') throw new Error('INVALID_SALE_INPUT');
      if (!shareType) throw new Error('INVALID_INPUT');
      const { data: coupon } = await db.from('coupon').select('id').eq('id', couponId).eq('user_id', user.id).is('deleted_at', null).maybeSingle();
      if (!coupon) throw new Error('NOT_FOUND');
      await expireStaleShares(db, user.id, couponId);
      // Replacing beats erroring: the previous link was never handed to anyone
      // in particular, and leaving it live would defeat revocation.
      const { data: replacedLinks } = await db.from('coupon_shares').update({ status: 'revoked', revoked_at: new Date().toISOString() })
        .eq('coupon_id', couponId).eq('shared_by_user_id', user.id)
        .eq('status', 'pending').is('shared_with_user_id', null).select('sale_id');
      const replacedSaleIds = (replacedLinks || []).map((row) => row.sale_id).filter(Boolean);
      if (replacedSaleIds.length) await db.from('coupon_sales').update({ status: 'cancelled', updated_at: new Date().toISOString() }).in('id', replacedSaleIds);
      const token = crypto.randomUUID();
      const expires = new Date(Date.now() + SHARE_LINK_TTL_MS);
      const saleId = await createPendingSale(db, user.id, couponId, sale);
      const { data, error } = await db.from('coupon_shares').insert({
        coupon_id: couponId, shared_by_user_id: user.id, shared_with_user_id: null,
        recipient_email: null, share_type: shareType, share_token: token,
        share_expires_at: expires.toISOString(), status: 'pending', created_at: new Date().toISOString(), sale_id: saleId,
      }).select('id').single();
      if (error) {
        if (saleId) await db.from('coupon_sales').delete().eq('id', saleId).eq('seller_user_id', user.id).eq('status', 'pending');
        throw error;
      }
      if (saleId) {
        await db.from('coupon_sales').update({ share_id: data.id }).eq('id', saleId);
        await db.from('coupon').update({ sale_id: saleId }).eq('id', couponId).eq('user_id', user.id);
      }
      return jsonResponseFor(req, { data: { id: data.id, token, shareType, expiresAt: expires.toISOString() } }, 201);
    }

    // The preview names the coupon without giving it away. The code stays out
    // of the response until the claim goes through.
    if (body.action === 'share_link_preview') {
      const share = await openShareByToken(db, body.token);
      const { data: coupon } = await db.from('coupon')
        .select('id,company,description,value,used_value,expiration').eq('id', share.coupon_id).is('deleted_at', null).maybeSingle();
      if (!coupon) throw new Error('NOT_FOUND');
      const { data: sender } = await db.from('users').select('first_name').eq('id', share.shared_by_user_id).maybeSingle();
      const decrypted = await decryptCoupon(coupon as Record<string, unknown>);
      return jsonResponseFor(req, { data: {
        company: decrypted.company,
        description: decrypted.description,
        value: coupon.value,
        usedValue: coupon.used_value,
        expiration: coupon.expiration,
        shareType: share.share_type,
        senderFirstName: sender?.first_name || null,
        isOwnLink: share.shared_by_user_id === user.id,
        expiresAt: share.share_expires_at,
      } });
    }

    if (body.action === 'claim_share_link') {
      if (typeof body.accept !== 'boolean') throw new Error('INVALID_INPUT');
      const share = await openShareByToken(db, body.token);
      if (share.shared_by_user_id === user.id) throw new Error('CANNOT_CLAIM_OWN_SHARE');
      const { data: existing } = await db.from('coupon_shares').select('id')
        .eq('coupon_id', share.coupon_id).eq('shared_with_user_id', user.id)
        .in('status', ['pending', 'accepted']).maybeSingle();
      if (existing) throw new Error('SHARE_ALREADY_EXISTS');
      if (!body.accept) {
        // Declining burns the link. A coupon offered and refused should not sit
        // around waiting for the next person who happens to see the QR code.
        // The update is conditional, so a decline that arrives after somebody
        // claimed the link loses here instead of cancelling their sale.
        const { data: declined, error } = await db.from('coupon_shares').update({ status: 'declined' })
          .eq('id', share.id).eq('status', 'pending').is('shared_with_user_id', null)
          .select('id').maybeSingle();
        if (error) throw error;
        if (!declined) throw new Error('SHARE_ALREADY_CLAIMED');
        if (share.sale_id) {
          const { error: saleError } = await db.from('coupon_sales')
            .update({ status: 'declined', updated_at: new Date().toISOString() })
            .eq('id', share.sale_id).eq('status', 'pending');
          if (saleError) throw saleError;
          await db.from('coupon').update({ sale_id: null })
            .eq('id', share.coupon_id).eq('user_id', share.shared_by_user_id).eq('sale_id', share.sale_id);
        }
        return jsonResponseFor(req, { data: { status: 'declined', couponId: share.coupon_id } });
      }
      // Claiming the row and answering it are two steps, so the update is
      // conditional on the row still being unclaimed. Two people scanning the
      // same code race here, and exactly one of them wins.
      const { data: claimed, error: claimError } = await db.from('coupon_shares')
        .update({ shared_with_user_id: user.id })
        .eq('id', share.id).eq('status', 'pending').is('shared_with_user_id', null)
        .select('id').maybeSingle();
      if (claimError) throw claimError;
      if (!claimed) throw new Error('SHARE_ALREADY_CLAIMED');
      const callerDb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
        global: { headers: { Authorization: req.headers.get('Authorization') || '' } },
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data, error } = await callerDb.rpc('respond_to_coupon_share', { p_share_id: share.id, p_accept: true });
      if (error) {
        // Do not leave the row bound to someone who never received anything.
        await db.from('coupon_shares').update({ shared_with_user_id: null }).eq('id', share.id).eq('status', 'pending');
        throw error;
      }
      const status = data?.[0]?.new_status || 'accepted';
      // The row still carries the link's 24-hour expiry. Now that the coupon
      // has a recipient, the share runs for the month an invitation would have.
      if (status === 'accepted') {
        const { error: expiryError } = await db.from('coupon_shares')
          .update({ share_expires_at: new Date(Date.now() + SHARE_LIFETIME_MS).toISOString() })
          .eq('id', share.id);
        if (expiryError) throw expiryError;
      }
      await afterResponse(sendSilentWalletSyncPush(db, [user.id, share.shared_by_user_id]));
      return jsonResponseFor(req, { data: { status, couponId: share.coupon_id } });
    }

    if (body.action === 'respond_to_share') {
      const id = assertId(body.id);
      if (typeof body.accept !== 'boolean') throw new Error('INVALID_INPUT');
      const callerDb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
        global: { headers: { Authorization: req.headers.get('Authorization') || '' } },
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data, error } = await callerDb.rpc('respond_to_coupon_share', { p_share_id: id, p_accept: body.accept });
      if (error) throw error;
      if (body.accept) {
        const { data: shareRow } = await db.from('coupon_shares').select('shared_by_user_id,shared_with_user_id').eq('id', id).maybeSingle();
        await afterResponse(sendSilentWalletSyncPush(
          db,
          [user.id, shareRow?.shared_by_user_id, shareRow?.shared_with_user_id].filter((v): v is number => typeof v === 'number'),
        ));
      }
      return jsonResponseFor(req, { data: data?.[0] || null });
    }
    if (body.action === 'revoke_share') {
      const id = assertId(body.id);
      const { data, error } = await db.from('coupon_shares').update({ status: 'revoked', revoked_at: new Date().toISOString() }).eq('id', id).eq('shared_by_user_id', user.id).in('status', ['pending', 'accepted']).select('id').maybeSingle();
      if (error) throw error;
      if (!data) throw new Error('NOT_FOUND');
      const { data: revokedShare } = await db.from('coupon_shares').select('sale_id,coupon_id,shared_with_user_id').eq('id', id).maybeSingle();
      if (revokedShare?.sale_id) {
        await db.from('coupon_sales').update({ status: 'cancelled', updated_at: new Date().toISOString() }).eq('id', revokedShare.sale_id).eq('seller_user_id', user.id);
        await db.from('coupon').update({ sale_id: null }).eq('id', revokedShare.coupon_id).eq('user_id', user.id).eq('sale_id', revokedShare.sale_id);
      }
      await afterResponse(sendSilentWalletSyncPush(
        db,
        [user.id, revokedShare?.shared_with_user_id].filter((v): v is number => typeof v === 'number'),
      ));
      return jsonResponseFor(req, { data });
    }
    throw new Error('INVALID_ACTION');
  } catch (error) {
    const message = publicError(error);
    const status = message === 'UNAUTHENTICATED' ? 401 : message === 'RATE_LIMITED' ? 429 : message === 'FORBIDDEN' ? 403 : message === 'NOT_FOUND' ? 404 : message === 'SHARE_ALREADY_EXISTS' || message === 'SHARE_ALREADY_CLAIMED' || message === 'SALE_ALREADY_EXISTS' ? 409 : message === 'SHARE_LINK_INVALID' ? 410 : message === 'CANNOT_CLAIM_OWN_SHARE' ? 400 : message.startsWith('INVALID_') || message === 'RECIPIENT_NOT_FOUND' ? 400 : 500;
    console.error('coupon-vault', error instanceof Error ? error.message : message);
    return jsonResponseFor(req, { error: message }, status);
  }
}
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { extractClientIp, requireUser } from './auth.ts';
import { publicError } from './publicError.ts';
import { revokeAppleToken } from './appleRevoke.ts';
import { isWebLink } from './untrusted.ts';
import { takeLimit } from './requestLimit.ts';
import { corsHeadersFor, jsonResponseFor } from './cors.ts';
import { decryptCouponValue, encryptCouponValue } from './encryption.ts';
import { afterResponse, sendSilentWalletSyncPush } from './expoPush.ts';

const SENSITIVE = ['code', 'description', 'buyme_coupon_url', 'strauss_coupon_url', 'xgiftcard_coupon_url', 'xtra_coupon_url', 'cvv', 'card_exp'] as const;
const WRITABLE = new Set([
  'company', ...SENSITIVE, 'value', 'cost', 'used_value', 'status', 'expiration', 'date_added',
  'is_one_time', 'purpose', 'auto_download_details', 'auto_update', 'last_scraped',
  'last_detail_view', 'last_company_view', 'last_code_view', 'show_in_widget', 'widget_display_order', 'source',
]);

// A share link lives for a day. Long enough to hand a phone to a friend,
// short enough that a link forwarded by mistake is worthless by tomorrow.
const SHARE_LINK_TTL_MS = 24 * 60 * 60 * 1000;

type OpenShare = {
  id: number; coupon_id: number; shared_by_user_id: number;
  share_type: string; share_expires_at: string; sale_id: number | null;
};

async function openShareByToken(db: ReturnType<typeof admin>, token: unknown): Promise<OpenShare> {
  if (typeof token !== 'string' || !/^[0-9a-f-]{36}$/i.test(token)) throw new Error('INVALID_INPUT');
  const { data, error } = await db.from('coupon_shares')
    .select('id,coupon_id,shared_by_user_id,share_type,share_expires_at,status,shared_with_user_id,sale_id')
    .eq('share_token', token).maybeSingle();
  if (error) throw error;
  // One error for "wrong token", "already taken" and "too late". Distinguishing
  // them would tell a stranger holding a guessed token what they nearly had.
  if (!data || data.status !== 'pending' || data.shared_with_user_id !== null) throw new Error('SHARE_LINK_INVALID');
  if (new Date(data.share_expires_at).getTime() <= Date.now()) throw new Error('SHARE_LINK_INVALID');
  return data as OpenShare;
}

const admin = () => createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function syncCouponStakeholders(
  db: ReturnType<typeof admin>,
  ownerId: number,
  couponIds: number[],
): Promise<void> {
  if (!couponIds.length) {
    await sendSilentWalletSyncPush(db, ownerId);
    return;
  }
  const { data: shares } = await db
    .from('coupon_shares')
    .select('shared_with_user_id')
    .in('coupon_id', couponIds)
    .eq('share_type', 'shared')
    .eq('status', 'accepted')
    .gt('share_expires_at', new Date().toISOString());
  const recipients = (shares || [])
    .map((row: { shared_with_user_id: number | null }) => row.shared_with_user_id)
    .filter((id): id is number => typeof id === 'number');
  await sendSilentWalletSyncPush(db, [ownerId, ...recipients]);
}

async function deleteStorageFolder(
  db: ReturnType<typeof admin>,
  bucket: string,
  prefix: string,
): Promise<void> {
  for (;;) {
    const { data, error } = await db.storage.from(bucket).list(prefix, { limit: 100, offset: 0 });
    if (error) throw error;
    const paths = (data || [])
      .filter((item) => item.id)
      .map((item) => `${prefix}/${item.name}`);
    if (!paths.length) return;
    const { error: removeError } = await db.storage.from(bucket).remove(paths);
    if (removeError) throw removeError;
  }
}

function profileImagePath(value: unknown): string | null {
  if (typeof value !== 'string' || !value) return null;
  if (value.startsWith('profile-image:')) return value.slice('profile-image:'.length) || null;
  try {
    const marker = '/storage/v1/object/public/profile-images/';
    const pathname = new URL(value).pathname;
    const index = pathname.indexOf(marker);
    return index < 0 ? null : decodeURIComponent(pathname.slice(index + marker.length)) || null;
  } catch {
    return null;
  }
}

async function decryptCoupon<T extends Record<string, unknown>>(coupon: T): Promise<T> {
  const result: Record<string, unknown> = { ...coupon };
  await Promise.all(SENSITIVE.map(async (field) => {
    const value = result[field];
    if (typeof value === 'string' && value) result[field] = await decryptCouponValue(value);
  }));
  return result as T;
}

async function encryptedInput(input: unknown): Promise<Record<string, unknown>> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('INVALID_INPUT');
  const result: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(input)) {
    if (!WRITABLE.has(field)) continue;
    if (field.endsWith('_coupon_url') && typeof value === 'string' && !isWebLink(value)) throw new Error('INVALID_URL');
    result[field] = SENSITIVE.includes(field as typeof SENSITIVE[number]) && typeof value === 'string' && value
      ? await encryptCouponValue(value)
      : value;
  }
  return result;
}

function assertId(value: unknown): number {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('INVALID_INPUT');
  return id;
}

function publicId(value: unknown): string | null {
  const id = typeof value === 'string' ? value.trim() : '';
  return /^cpn_[0-9a-f]{20}$/.test(id) ? id : null;
}

function assertIds(value: unknown): number[] {
  const list = Array.isArray(value) ? value : [value];
  const ids = list.map(assertId);
  if (!ids.length || ids.length > 200) throw new Error('INVALID_INPUT');
  return Array.from(new Set(ids));
}

function saleInput(value: unknown): { salePrice: number; buyerName: string | null; buyerPhone: string | null; buyerEmail: string | null } | null {
  if (value == null) return null;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('INVALID_SALE_INPUT');
  const row = value as Record<string, unknown>;
  const salePrice = Number(row.salePrice);
  const buyerName = String(row.buyerName || '').trim() || null;
  const buyerPhone = String(row.buyerPhone || '').trim() || null;
  const buyerEmail = String(row.buyerEmail || '').trim().toLowerCase() || null;
  if (row.salePrice == null || row.salePrice === '' || !Number.isFinite(salePrice) || salePrice < 0
    || (buyerEmail && !/^\S+@\S+\.\S+$/.test(buyerEmail))) throw new Error('INVALID_SALE_INPUT');
  return { salePrice, buyerName, buyerPhone, buyerEmail };
}

async function createPendingSale(db: ReturnType<typeof admin>, userId: number, couponId: number, sale: ReturnType<typeof saleInput>): Promise<number | null> {
  if (!sale) return null;
  const { data: coupon, error: couponError } = await db.from('coupon')
    .select('id,company,description,value,cost,used_value,expiration').eq('id', couponId).eq('user_id', userId).single();
  if (couponError) throw couponError;
  const { data, error } = await db.from('coupon_sales').insert({
    coupon_id: coupon.id, seller_user_id: userId, sale_type: 'transfer', status: 'pending',
    buyer_name: sale.buyerName, buyer_phone: sale.buyerPhone,
    buyer_email: sale.buyerEmail, sale_price: sale.salePrice,
    coupon_value_snapshot: coupon.value, coupon_cost_snapshot: coupon.cost,
    coupon_used_value_snapshot: coupon.used_value, company_snapshot: coupon.company,
    description_snapshot: coupon.description, expiration_snapshot: coupon.expiration,
  }).select('id').single();
  if (error) throw error;
  return data.id;
}

export async function handleCouponVault(req: Request, readActor?: Awaited<ReturnType<typeof requireUser>>): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeadersFor(req) });
  try {
    const user = readActor ?? await requireUser(req);
    const body = await req.json();
    if (readActor && !['list','get','list_deleted','list_sales','shared_with_me','my_shares','share_link_preview'].includes(body.action)) throw new Error('FORBIDDEN');
    const db = admin();

    if (body.action === 'list') {
      // Two independent reads, and the wallet at launch waits for both.
      const [{ data: owned, error: ownedError }, { data: sharedRows, error: sharedError }] = await Promise.all([
        db.from('coupon').select('*').eq('user_id', user.id).is('deleted_at', null).neq('status', 'נמכר'),
        db
          .from('coupon_shares')
          .select('coupon:coupon_id(*)')
          .eq('shared_with_user_id', user.id)
          .eq('share_type', 'shared')
          .eq('status', 'accepted')
          .gt('share_expires_at', new Date().toISOString()),
      ]);
      if (ownedError) throw ownedError;
      if (sharedError) throw sharedError;

      const byId = new Map<number, Record<string, unknown>>();
      for (const coupon of owned || []) byId.set(coupon.id, { ...coupon, is_shared_with_me: false });
      for (const row of (readActor ? [] : sharedRows) || []) {
        const relatedCoupon = Array.isArray(row.coupon) ? row.coupon[0] : row.coupon;
        const coupon = relatedCoupon as unknown as Record<string, unknown> | null;
        // The owner may have moved a shared coupon to their trash.
        if (coupon && typeof coupon.id === 'number' && !coupon.deleted_at && !byId.has(coupon.id)) {
          byId.set(coupon.id, { ...coupon, is_shared_with_me: true });
        }
      }

      const coupons = Array.from(byId.values()).sort((a, b) =>
        String(b.date_added || '').localeCompare(String(a.date_added || ''))
      );
      return jsonResponseFor(req, { data: await Promise.all(coupons.map(decryptCoupon)) });
    }
    if (body.action === 'get') {
      const opaqueId = publicId(body.publicId);
      const query = db.from('coupon').select('*');
      const { data, error } = opaqueId
        ? await query.eq('public_id', opaqueId).maybeSingle()
        : await query.eq('id', assertId(body.id)).maybeSingle();
      if (error) throw error;
      if (!data) throw new Error('NOT_FOUND');
      let isSharedWithMe = false;
      if (readActor && data.user_id !== user.id) throw new Error('NOT_FOUND');
      if (data.user_id !== user.id) {
        // In the owner's trash means gone for everyone it was shared with.
        if (data.deleted_at) throw new Error('NOT_FOUND');
        const { data: grant } = await db.from('coupon_shares').select('id')
          .eq('coupon_id', data.id).eq('shared_with_user_id', user.id)
          .eq('share_type', 'shared').eq('status', 'accepted')
          .gt('share_expires_at', new Date().toISOString()).maybeSingle();
        if (!grant) throw new Error('NOT_FOUND');
        isSharedWithMe = true;
      }
      return jsonResponseFor(req, { data: await decryptCoupon({ ...data, is_shared_with_me: isSharedWithMe }) });
    }
    if (body.action === 'create') {
      const input = await encryptedInput(body.coupon);
      if (typeof input.company !== 'string' || !input.company.trim() || typeof input.code !== 'string' || !input.code) throw new Error('INVALID_INPUT');
      // Optional and additive: a caller that retries a create can send the same key and
      // get the coupon it already made instead of a second one. Callers that send
      // nothing behave exactly as before.
      const opKey = typeof (body as any).idempotencyKey === 'string' && (body as any).idempotencyKey.trim()
        ? (body as any).idempotencyKey.trim().slice(0, 200)
        : null;
      const existingForKey = async () => {
        if (!opKey) return null;
        const { data } = await db.from('coupon').select('*').eq('user_id', user.id).eq('client_op_key', opKey).maybeSingle();
        return data ?? null;
      };
      const already = await existingForKey();
      if (already) return jsonResponseFor(req, { data: await decryptCoupon(already) });
      const { data, error } = await db.from('coupon').insert({ auto_update: false, ...input, user_id: user.id, ...(opKey ? { client_op_key: opKey } : {}) }).select('*').single();
      if (error) {
        // Two attempts raced past the lookup; the unique index kept one row, so answer
        // with it rather than failing the second attempt.
        if ((error as any).code === '23505' && opKey) {
          const raced = await existingForKey();
          if (raced) return jsonResponseFor(req, { data: await decryptCoupon(raced) });
        }
        throw error;
      }
      await afterResponse(sendSilentWalletSyncPush(db, user.id));
      return jsonResponseFor(req, { data: await decryptCoupon(data) }, 201);
    }
    if (body.action === 'update') {
      const id = assertId(body.id);
      const { data: owned } = await db.from('coupon').select('id').eq('id', id).eq('user_id', user.id).maybeSingle();
      if (!owned) throw new Error('NOT_FOUND');
      const input = await encryptedInput(body.updates);
      const { data, error } = await db.from('coupon').update(input).eq('id', id).eq('user_id', user.id).select('*').single();
      if (error) throw error;
      await afterResponse(syncCouponStakeholders(db, user.id, [id]));
      return jsonResponseFor(req, { data: await decryptCoupon(data) });
    }
    // Soft delete: move coupons to the "recently deleted" holding area. The
    // nightly purge_soft_deleted_coupons() job clears them after 30 days.
    if (body.action === 'soft_delete') {
      const ids = assertIds(body.ids ?? body.id);
      const { data, error } = await db.from('coupon')
        .update({ deleted_at: new Date().toISOString() })
        .in('id', ids).eq('user_id', user.id).is('deleted_at', null)
        .select('id');
      if (error) throw error;
      const changedIds = (data || []).map((r) => r.id);
      if (changedIds.length) await afterResponse(syncCouponStakeholders(db, user.id, changedIds));
      return jsonResponseFor(req, { data: { ids: changedIds } });
    }
    if (body.action === 'restore') {
      const ids = assertIds(body.ids ?? body.id);
      const { data, error } = await db.from('coupon')
        .update({ deleted_at: null })
        .in('id', ids).eq('user_id', user.id).not('deleted_at', 'is', null)
        .select('id');
      if (error) throw error;
      const changedIds = (data || []).map((r) => r.id);
      if (changedIds.length) await afterResponse(syncCouponStakeholders(db, user.id, changedIds));
      return jsonResponseFor(req, { data: { ids: changedIds } });
    }
    // Hard delete, only from the trash — a coupon still in the wallet cannot be
    // permanently removed without first soft-deleting it.
    if (body.action === 'hard_delete') {
      const ids = assertIds(body.ids ?? body.id);
      const { data, error } = await db.from('coupon')
        .delete()
        .in('id', ids).eq('user_id', user.id).not('deleted_at', 'is', null)
        .select('id');
      if (error) throw error;
      const changedIds = (data || []).map((r) => r.id);
      if (changedIds.length) await afterResponse(syncCouponStakeholders(db, user.id, changedIds));
      return jsonResponseFor(req, { data: { ids: changedIds } });
    }
    if (body.action === 'list_deleted') {
      const { data, error } = await db.from('coupon').select('*')
        .eq('user_id', user.id).not('deleted_at', 'is', null)
        .order('deleted_at', { ascending: false });
      if (error) throw error;
      return jsonResponseFor(req, { data: await Promise.all((data || []).map(decryptCoupon)) });
    }
    if (body.action === 'record_manual_sale') {
      const couponId = assertId(body.couponId);
      const sale = saleInput(body.sale);
      if (!sale) throw new Error('INVALID_SALE_INPUT');
      const callerDb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
        global: { headers: { Authorization: req.headers.get('Authorization') || '' } },
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data, error } = await callerDb.rpc('record_manual_coupon_sale', {
        p_coupon_id: couponId, p_sale_price: sale.salePrice,
        p_buyer_name: sale.buyerName, p_buyer_phone: sale.buyerPhone, p_buyer_email: sale.buyerEmail,
      });
      if (error) throw error;
      await afterResponse(syncCouponStakeholders(db, user.id, [couponId]));
      return jsonResponseFor(req, { data: { id: data } }, 201);
    }
    if (body.action === 'list_sales') {
      const { data, error } = await db.from('coupon_sales').select('*')
        .eq('seller_user_id', user.id).order('created_at', { ascending: false });
      if (error) throw error;
      const safe = (data || []).map(({ description_snapshot: _description, ...sale }) => sale);
      return jsonResponseFor(req, { data: safe });
    }
    // GDPR art. 7 / Israeli PPL — a demonstrable consent trail. Idempotent per
    // version: re-calling with the same version just refreshes the timestamp.
    if (body.action === 'record_consent') {
      const version = typeof body.version === 'string' && body.version.trim() ? body.version.trim().slice(0, 20) : '1.0';
      const extractedIp = extractClientIp(req);
      const ip = extractedIp === 'unknown' ? null : extractedIp;
      await db.from('user_consents').insert({
        user_id: user.id,
        consent_status: true,
        version,
        timestamp: new Date().toISOString(),
        ip_address: ip,
      });
      await db.from('users').update({
        privacy_consent_version: version,
        privacy_consent_at: new Date().toISOString(),
      }).eq('id', user.id);
      return jsonResponseFor(req, { data: { version } });
    }

    // GDPR art. 15 + 20 / Israeli PPL s. 13 — account data in one JSON
    // document. Coupon secrets are decrypted so the export is usable.
    if (body.action === 'export_account') {
      const ids = (await db.from('coupon').select('id').eq('user_id', user.id)).data?.map((r) => r.id) ?? [];
      const grab = async (table: string, column: string, value: unknown) => {
        const { data, error } = await db.from(table).select('*').eq(column, value);
        if (error) throw error;
        return data ?? [];
      };

      const [profile, coupons, usage, transactions, tags, activities, consents, optOuts, notifications, notifPrefs, gptUsage, referralCodes, pushSubscriptions, tourProgress, notificationEvents, couponAlerts, newsletterSendings, autoUpdateRuns, referralApplications, ownReferral, usageImports, couponSales] = await Promise.all([
        db.from('users').select('id,public_id,auth_user_id,email,first_name,last_name,gender,created_at,profile_description,profile_image,google_id,newsletter_subscription,marketing_consent_at,marketing_consent_source,marketing_consent_version,telegram_monthly_summary,allow_widget_access,push_token,privacy_consent_version,privacy_consent_at').eq('id', user.id).maybeSingle(),
        db.from('coupon').select('*').eq('user_id', user.id),
        ids.length ? db.from('coupon_usage').select('*').in('coupon_id', ids) : Promise.resolve({ data: [] }),
        ids.length ? db.from('coupon_transaction').select('*').in('coupon_id', ids) : Promise.resolve({ data: [] }),
        ids.length ? db.from('coupon_tags').select('coupon_id, tag:tag_id(name)').in('coupon_id', ids) : Promise.resolve({ data: [] }),
        grab('user_activities', 'user_id', user.id),
        grab('user_consents', 'user_id', user.id),
        grab('opt_outs', 'user_id', user.id),
        grab('notifications', 'user_id', user.id),
        grab('notification_preferences', 'user_id', user.id),
        grab('gpt_usage', 'user_id', user.id),
        grab('referral_codes', 'user_id', user.id),
        grab('push_subscriptions', 'user_id', user.id),
        grab('user_tour_progress', 'user_id', user.id),
        grab('notification_events', 'user_id', user.id),
        grab('coupon_alerts', 'user_id', user.id),
        grab('newsletter_sendings', 'user_id', user.id),
        grab('auto_update_runs', 'user_id', user.id),
        grab('referral_applications', 'user_id', user.id),
        grab('referrals', 'referred_user_id', user.id),
        grab('coupon_usage_imports', 'user_id', user.id),
        grab('coupon_sales', 'seller_user_id', user.id),
      ]);

      const shares = await db.from('coupon_shares').select('*').or(`shared_by_user_id.eq.${user.id},shared_with_user_id.eq.${user.id}`);
      let exportedProfile: Record<string, unknown> | null = profile.data
        ? { ...profile.data }
        : null;
      const imagePath = profileImagePath(exportedProfile?.profile_image);
      if (exportedProfile && imagePath) {
        const { data: signedImage, error: signedImageError } = await db.storage
          .from('profile-images').createSignedUrl(imagePath, 60 * 60);
        if (signedImageError) throw signedImageError;
        exportedProfile = {
          ...exportedProfile,
          profile_image_download_url: signedImage.signedUrl,
          profile_image_download_url_expires_in_seconds: 60 * 60,
        };
      }

      return jsonResponseFor(req, {
        data: {
          exported_at: new Date().toISOString(),
          profile: exportedProfile,
          coupons: await Promise.all((coupons.data || []).map(decryptCoupon)),
          coupon_usage: usage.data ?? [],
          coupon_transactions: transactions.data ?? [],
          coupon_tags: tags.data ?? [],
          coupon_shares: shares.data ?? [],
          activity_log: activities,
          consents,
          marketing_opt_outs: optOuts,
          notifications,
          notification_preferences: notifPrefs,
          ai_usage: gptUsage,
          referral_codes: referralCodes,
          push_subscriptions: pushSubscriptions,
          tour_progress: tourProgress,
          notification_events: notificationEvents,
          coupon_alerts: couponAlerts,
          newsletter_sendings: newsletterSendings,
          automatic_update_runs: autoUpdateRuns,
          referral_applications: referralApplications,
          referral_attribution: ownReferral,
          coupon_usage_imports: usageImports,
          coupon_sales: couponSales,
          agent_connections: (await db.from('agent_connections').select('id,label,token_prefix,scopes,consent_version,created_at,expires_at,revoked_at,last_used_at').eq('user_id', user.id)).data ?? [],
          agent_actions: await Promise.all(((await db.from('agent_actions').select('id,connection_id,action,state,created_at,expires_at,approved_at,completed_at,payload_encrypted,receipt_encrypted').eq('user_id', user.id)).data ?? []).map(async ({payload_encrypted,receipt_encrypted,...row}) => ({...row,proposal:JSON.parse(await decryptCouponValue(payload_encrypted)),receipt:receipt_encrypted?JSON.parse(await decryptCouponValue(receipt_encrypted)):null}))),
          agent_audit: await grab('agent_audit','user_id',user.id),
          agent_oauth_requests: (await db.from('agent_oauth_requests').select('id,client_id,redirect_uri,resource,scopes,approved_scopes,consent_at,consumed_at,expires_at').eq('user_id',user.id)).data ?? [],
          coupon_purchases: await grab('coupon_purchases','user_id',user.id),
        },
      });
    }

    // GDPR art. 17 / Israeli PPL s. 14 — immediate, complete erasure.
    if (body.action === 'delete_account') {
      const { data: account, error: accountError } = await db.from('users')
        .select('auth_user_id').eq('id', user.id).single();
      if (accountError) throw accountError;
      const authUserId = user.auth_user_id || account.auth_user_id;
      if (!authUserId) throw new Error('AUTH_ID_NOT_FOUND');
      if (!account.auth_user_id) {
        const { error: authLinkError } = await db.from('users')
          .update({ auth_user_id: authUserId }).eq('id', user.id);
        if (authLinkError) throw authLinkError;
      }
      // Storage objects are not database rows and do not follow SQL cascades.
      // Delete them first; a failure must not be reported as full erasure.
      await deleteStorageFolder(db, 'profile-images', authUserId);
      const { error } = await db.rpc('delete_account_data', { p_user_id: user.id });
      if (error) throw error;
      // After the erasure, so a deletion that failed leaves sign-in working.
      const appleRevoked = await revokeAppleToken(body.apple_refresh_token);
      return jsonResponseFor(req, { data: { deleted: true, apple_revoked: appleRevoked } });
    }

    if (body.action === 'shared_with_me') {
      const { data, error } = await db.from('coupon_shares').select('*, coupon:coupon_id(id,public_id,company,description,value,used_value,code,expiration,deleted_at), shared_by:shared_by_user_id(email,first_name,last_name)').eq('shared_with_user_id', user.id).in('status', ['pending', 'accepted']).gt('share_expires_at', new Date().toISOString()).order('created_at', { ascending: false });
      if (error) throw error;
      // In the owner's trash means gone here too, as in the wallet list.
      const live = (data || []).filter((share) => !share.coupon?.deleted_at);
      const hydrated = await Promise.all(live.map(async (share) => {
        const coupon = share.coupon ? await decryptCoupon(share.coupon) : null;
        // Invitation reveals its subject, not its secret. Code becomes visible
        // only after the recipient explicitly accepts.
        if (coupon && share.status === 'pending') coupon.code = null;
        return { ...share, coupon };
      }));
      return jsonResponseFor(req, { data: hydrated });
    }
    if (body.action === 'my_shares') {
      const { data, error } = await db.from('coupon_shares').select('*, coupon:coupon_id(id,user_id,company,description,value,used_value,expiration), shared_with:shared_with_user_id(email,first_name,last_name)').eq('shared_by_user_id', user.id).neq('status', 'revoked').order('created_at', { ascending: false });
      if (error) throw error;
      const hydrated = await Promise.all((data || []).map(async (share) => {
        if (!share.coupon) return { ...share, coupon: null };
        const { user_id: holder, ...coupon } = share.coupon;
        // After a transfer the list keeps what was sent and to whom; the
        // balance and notes are the new owner's.
        if (holder !== user.id) return { ...share, coupon: { id: coupon.id, company: coupon.company } };
        return { ...share, coupon: await decryptCoupon(coupon) };
      }));
      return jsonResponseFor(req, { data: hydrated });
    }
    if (body.action === 'create_share') {
      const couponId = assertId(body.couponId);
      const email = String(body.recipientEmail || '').trim().toLowerCase();
      const shareType = body.shareType === 'transfer' ? 'transfer' : body.shareType === 'shared' ? 'shared' : null;
      const sale = saleInput(body.sale);
      if (sale && shareType !== 'transfer') throw new Error('INVALID_SALE_INPUT');
      if (!/^\S+@\S+\.\S+$/.test(email) || !shareType) throw new Error('INVALID_INPUT');
      const { data: coupon } = await db.from('coupon').select('id').eq('id', couponId).eq('user_id', user.id).maybeSingle();
      if (!coupon) throw new Error('NOT_FOUND');
      // The answer says whether an address is registered, which the person
      // sharing needs to know, so the number of questions is what is limited.
      if (!(await takeLimit(db, `share-lookup:${user.id}`, 40, 24 * 60 * 60))) throw new Error('RATE_LIMITED');
      const { data: target } = await db.from('users').select('id').eq('email', email).maybeSingle();
      if (!target || target.id === user.id) throw new Error('RECIPIENT_NOT_FOUND');
      const { data: existing } = await db.from('coupon_shares').select('id')
        .eq('coupon_id', couponId).eq('shared_with_user_id', target.id)
        .in('status', ['pending', 'accepted']).maybeSingle();
      if (existing) throw new Error('SHARE_ALREADY_EXISTS');
      const expires = new Date(); expires.setDate(expires.getDate() + 30);
      const saleId = await createPendingSale(db, user.id, couponId, sale);
      const { data, error } = await db.from('coupon_shares').insert({ coupon_id: couponId, shared_by_user_id: user.id, shared_with_user_id: target.id, recipient_email: email, share_type: shareType, share_token: crypto.randomUUID(), share_expires_at: expires.toISOString(), status: 'pending', created_at: new Date().toISOString(), sale_id: saleId }).select('id').single();
      if (error) {
        if (saleId) await db.from('coupon_sales').delete().eq('id', saleId).eq('seller_user_id', user.id).eq('status', 'pending');
        throw error;
      }
      if (saleId) {
        await db.from('coupon_sales').update({ share_id: data.id }).eq('id', saleId);
        await db.from('coupon').update({ sale_id: saleId }).eq('id', couponId).eq('user_id', user.id);
      }
      // Invitation and mail are one server-side workflow. Waiting here avoids
      // losing the mail when the app closes immediately after the mutation.
      let emailSent = false;
      try {
        const notificationResponse = await fetch(`${Deno.env.get('SUPABASE_URL')!}/functions/v1/notify-event`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            Authorization: req.headers.get('Authorization') || '',
          },
          body: JSON.stringify({ event: 'share_received', couponId, recipientEmail: email }),
        });
        const notification = await notificationResponse.json();
        emailSent = notificationResponse.ok && notification?.result?.email === true;
      } catch (notificationError) {
        console.error('coupon-vault invitation notification', notificationError);
      }
      return jsonResponseFor(req, { data: { ...data, emailSent } }, 201);
    }
    // An open link is a bearer credential: whoever holds the token is the
    // recipient. It is kept deliberately short-lived and single-use, because
    // unlike an email invitation it cannot be aimed at anyone in particular.
    if (body.action === 'create_share_link') {
      const couponId = assertId(body.couponId);
      const shareType = body.shareType === 'transfer' ? 'transfer' : body.shareType === 'shared' ? 'shared' : null;
      const sale = saleInput(body.sale);
      if (sale && shareType !== 'transfer') throw new Error('INVALID_SALE_INPUT');
      if (!shareType) throw new Error('INVALID_INPUT');
      const { data: coupon } = await db.from('coupon').select('id').eq('id', couponId).eq('user_id', user.id).maybeSingle();
      if (!coupon) throw new Error('NOT_FOUND');
      // Replacing beats erroring: the previous link was never handed to anyone
      // in particular, and leaving it live would defeat revocation.
      const { data: replacedLinks } = await db.from('coupon_shares').update({ status: 'revoked', revoked_at: new Date().toISOString() })
        .eq('coupon_id', couponId).eq('shared_by_user_id', user.id)
        .eq('status', 'pending').is('shared_with_user_id', null).select('sale_id');
      const replacedSaleIds = (replacedLinks || []).map((row) => row.sale_id).filter(Boolean);
      if (replacedSaleIds.length) await db.from('coupon_sales').update({ status: 'cancelled', updated_at: new Date().toISOString() }).in('id', replacedSaleIds);
      const token = crypto.randomUUID();
      const expires = new Date(Date.now() + SHARE_LINK_TTL_MS);
      const saleId = await createPendingSale(db, user.id, couponId, sale);
      const { data, error } = await db.from('coupon_shares').insert({
        coupon_id: couponId, shared_by_user_id: user.id, shared_with_user_id: null,
        recipient_email: null, share_type: shareType, share_token: token,
        share_expires_at: expires.toISOString(), status: 'pending', created_at: new Date().toISOString(), sale_id: saleId,
      }).select('id').single();
      if (error) {
        if (saleId) await db.from('coupon_sales').delete().eq('id', saleId).eq('seller_user_id', user.id).eq('status', 'pending');
        throw error;
      }
      if (saleId) {
        await db.from('coupon_sales').update({ share_id: data.id }).eq('id', saleId);
        await db.from('coupon').update({ sale_id: saleId }).eq('id', couponId).eq('user_id', user.id);
      }
      return jsonResponseFor(req, { data: { id: data.id, token, shareType, expiresAt: expires.toISOString() } }, 201);
    }

    // The preview names the coupon without giving it away. The code stays out
    // of the response until the claim goes through.
    if (body.action === 'share_link_preview') {
      const share = await openShareByToken(db, body.token);
      const { data: coupon } = await db.from('coupon')
        .select('id,company,description,value,used_value,expiration').eq('id', share.coupon_id).maybeSingle();
      if (!coupon) throw new Error('NOT_FOUND');
      const { data: sender } = await db.from('users').select('first_name').eq('id', share.shared_by_user_id).maybeSingle();
      const decrypted = await decryptCoupon(coupon as Record<string, unknown>);
      return jsonResponseFor(req, { data: {
        company: decrypted.company,
        description: decrypted.description,
        value: coupon.value,
        usedValue: coupon.used_value,
        expiration: coupon.expiration,
        shareType: share.share_type,
        senderFirstName: sender?.first_name || null,
        isOwnLink: share.shared_by_user_id === user.id,
        expiresAt: share.share_expires_at,
      } });
    }

    if (body.action === 'claim_share_link') {
      if (typeof body.accept !== 'boolean') throw new Error('INVALID_INPUT');
      const share = await openShareByToken(db, body.token);
      if (share.shared_by_user_id === user.id) throw new Error('CANNOT_CLAIM_OWN_SHARE');
      const { data: existing } = await db.from('coupon_shares').select('id')
        .eq('coupon_id', share.coupon_id).eq('shared_with_user_id', user.id)
        .in('status', ['pending', 'accepted']).maybeSingle();
      if (existing) throw new Error('SHARE_ALREADY_EXISTS');
      if (!body.accept) {
        // Declining burns the link. A coupon offered and refused should not sit
        // around waiting for the next person who happens to see the QR code.
        const { error } = await db.from('coupon_shares').update({ status: 'declined' })
          .eq('id', share.id).eq('status', 'pending').is('shared_with_user_id', null);
        if (error) throw error;
        if (share.sale_id) await db.from('coupon_sales').update({ status: 'declined', updated_at: new Date().toISOString() }).eq('id', share.sale_id);
        return jsonResponseFor(req, { data: { status: 'declined', couponId: share.coupon_id } });
      }
      // Claiming the row and answering it are two steps, so the update is
      // conditional on the row still being unclaimed. Two people scanning the
      // same code race here, and exactly one of them wins.
      const { data: claimed, error: claimError } = await db.from('coupon_shares')
        .update({ shared_with_user_id: user.id })
        .eq('id', share.id).eq('status', 'pending').is('shared_with_user_id', null)
        .select('id').maybeSingle();
      if (claimError) throw claimError;
      if (!claimed) throw new Error('SHARE_ALREADY_CLAIMED');
      const callerDb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
        global: { headers: { Authorization: req.headers.get('Authorization') || '' } },
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data, error } = await callerDb.rpc('respond_to_coupon_share', { p_share_id: share.id, p_accept: true });
      if (error) {
        // Do not leave the row bound to someone who never received anything.
        await db.from('coupon_shares').update({ shared_with_user_id: null }).eq('id', share.id).eq('status', 'pending');
        throw error;
      }
      await afterResponse(sendSilentWalletSyncPush(db, [user.id, share.shared_by_user_id]));
      return jsonResponseFor(req, { data: { status: data?.[0]?.new_status || 'accepted', couponId: share.coupon_id } });
    }

    if (body.action === 'respond_to_share') {
      const id = assertId(body.id);
      if (typeof body.accept !== 'boolean') throw new Error('INVALID_INPUT');
      const callerDb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
        global: { headers: { Authorization: req.headers.get('Authorization') || '' } },
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data, error } = await callerDb.rpc('respond_to_coupon_share', { p_share_id: id, p_accept: body.accept });
      if (error) throw error;
      if (body.accept) {
        const { data: shareRow } = await db.from('coupon_shares').select('shared_by_user_id,shared_with_user_id').eq('id', id).maybeSingle();
        await afterResponse(sendSilentWalletSyncPush(
          db,
          [user.id, shareRow?.shared_by_user_id, shareRow?.shared_with_user_id].filter((v): v is number => typeof v === 'number'),
        ));
      }
      return jsonResponseFor(req, { data: data?.[0] || null });
    }
    if (body.action === 'revoke_share') {
      const id = assertId(body.id);
      const { data, error } = await db.from('coupon_shares').update({ status: 'revoked', revoked_at: new Date().toISOString() }).eq('id', id).eq('shared_by_user_id', user.id).in('status', ['pending', 'accepted']).select('id').maybeSingle();
      if (error) throw error;
      if (!data) throw new Error('NOT_FOUND');
      const { data: revokedShare } = await db.from('coupon_shares').select('sale_id,coupon_id,shared_with_user_id').eq('id', id).maybeSingle();
      if (revokedShare?.sale_id) {
        await db.from('coupon_sales').update({ status: 'cancelled', updated_at: new Date().toISOString() }).eq('id', revokedShare.sale_id).eq('seller_user_id', user.id);
        await db.from('coupon').update({ sale_id: null }).eq('id', revokedShare.coupon_id).eq('user_id', user.id);
      }
      await afterResponse(sendSilentWalletSyncPush(
        db,
        [user.id, revokedShare?.shared_with_user_id].filter((v): v is number => typeof v === 'number'),
      ));
      return jsonResponseFor(req, { data });
    }
    throw new Error('INVALID_ACTION');
  } catch (error) {
    const message = publicError(error);
    const status = message === 'UNAUTHENTICATED' ? 401 : message === 'RATE_LIMITED' ? 429 : message === 'FORBIDDEN' ? 403 : message === 'NOT_FOUND' ? 404 : message === 'SHARE_ALREADY_EXISTS' || message === 'SHARE_ALREADY_CLAIMED' ? 409 : message === 'SHARE_LINK_INVALID' ? 410 : message === 'CANNOT_CLAIM_OWN_SHARE' ? 400 : message.startsWith('INVALID_') || message === 'RECIPIENT_NOT_FOUND' ? 400 : 500;
    console.error('coupon-vault', error instanceof Error ? error.message : message);
    return jsonResponseFor(req, { error: message }, status);
  }
}
