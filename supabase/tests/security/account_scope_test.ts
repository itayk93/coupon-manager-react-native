// Two accounts in one small in-memory database, called through the real
// request handlers. The database applies the filters each query sends, so a
// query without its account filter returns the other account's rows and fails
// here. Auth, OpenAI, Brevo and Expo are fixtures; nothing leaves the process.
const handlers: Array<(req: Request) => Promise<Response>> = [];
(Deno as any).serve = (fn: any) => { handlers.push(fn); return {}; };
for (const [key, value] of Object.entries({
  SUPABASE_URL: 'https://local.invalid', SUPABASE_SERVICE_ROLE_KEY: 'service-test-only', SUPABASE_ANON_KEY: 'anon-test-only',
  ENCRYPTION_KEY: 'A'.repeat(43) + '=', OPENAI_API_KEY: 'test-only', EXPIRY_CRON_TOKEN: 'cron-test-only', ENGAGEMENT_CRON_TOKEN: 'cron-test-only',
  SSRF_ALLOWED_HOSTS: 'api.openai.com',
})) Deno.env.set(key, value);

type Row = Record<string, any>;
const authId = (id: number | string) => `00000000-0000-4000-8000-00000000000${id}`;
const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
const israelDate = (days: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(Date.now() + days * 86_400_000));
const PURCHASE = '00000000-0000-4000-8000-000000000001', PURCHASE_2 = '00000000-0000-4000-8000-000000000002';
const consent = { granted: true, version: 'coupon-openai-v1', provider: 'openai', updatedAt: '2026-01-01' };
const coupon = (id: number, user_id: number, extra: Row = {}): Row => ({
  id, user_id, public_id: `cpn_${String(id).padStart(20, '0')}`, company: `חברה ${id}`, code: `CODE-${id}`, description: `NOTE-${id}`,
  value: 100, cost: 80, used_value: 0, status: 'פעיל', expiration: null, date_added: '2026-01-01', deleted_at: null, ...extra,
});
const share = (id: number, coupon_id: number, by: number, to: number, status: string, share_type = 'shared'): Row => ({
  id, coupon_id, shared_by_user_id: by, shared_with_user_id: to, status, share_type, share_expires_at: inDays(1), created_at: '2026-01-01',
});
// Account 1 is the caller everywhere; every row of account 2 says so.
const fresh = (): Record<string, Row[]> => ({
  users: [1, 2].map((id) => ({ id, public_id: `u${id}`, email: `user${id}@example.com`, first_name: `NAME-${id}`, is_admin: false, is_deleted: false, auth_user_id: authId(id) })),
  coupon: [coupon(11, 1), coupon(21, 2)],
  coupon_shares: [],
  coupon_usage: [{ id: 1, coupon_id: 11, used_amount: 5, place_name: 'PLACE-1' }, { id: 2, coupon_id: 21, used_amount: 5, place_name: 'PLACE-2' }],
  coupon_transaction: [{ id: 1, coupon_id: 21, usage_amount: 5, location: 'PLACE-2' }],
  coupon_purchases: [{ id: PURCHASE_2, user_id: 2, receipt: { place_name: 'PLACE-2' } }],
  coupon_sales: [{ id: 2, seller_user_id: 2, company_snapshot: 'SALE-2', created_at: '2026-01-01' }],
  coupon_tags: [{ coupon_id: 21, tag: { id: 1, name: 'TAG-2' } }],
  notifications: [{ id: 2, user_id: 2, title: 'NOTICE-2', hide_from_view: false, timestamp: '2026-01-01' }],
  notification_preferences: [{ user_id: 2, email: false, push: false, in_app: true, quiet_until: '00:00', timezone: 'Asia/Jerusalem', windows: [77] }],
  referral_codes: [{ user_id: 2, code: 'REFER-2', revoked_at: null }],
  agent_actions: [{ id: 'action-2', user_id: 2, connection_id: 'connection-2', action: 'wallet.create', state: 'pending' }],
  coupon_merchant_search_cache: [], gpt_usage: [], agent_audit: [], coupon_alerts: [], notification_events: [], push_subscriptions: [],
});
let tables = fresh();
let models: Row[] = [];
let scopes = ['wallet.read', 'secrets.read', 'locations.read'];
let reply: (sent: Row) => Response | Promise<Response>;

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const says = (content: unknown) => json({ usage: { total_tokens: 5 }, choices: [{ message: { content: JSON.stringify(content) } }] });
const passes = (row: Row, column: string, filter: string): boolean => {
  if (filter.startsWith('not.')) return !passes(row, column, filter.slice(4));
  const [, op, raw] = filter.match(/^([a-z]+)\.(.*)$/s)!;
  const value = row[column] ?? null;
  const wanted = raw.replace(/^"|"$/g, '');
  if (op === 'is') return String(value) === wanted;
  if (value === null) return false;
  if (op === 'eq') return String(value) === wanted;
  if (op === 'neq') return String(value) !== wanted;
  if (op === 'gt') return String(value) > wanted;
  if (op === 'lt') return String(value) < wanted;
  if (op === 'in') return raw.slice(1, -1).split(',').map((v) => v.replace(/^"|"$/g, '')).includes(String(value));
  if (op === 'ilike') return String(value).toLowerCase().includes(wanted.replaceAll('%', '').toLowerCase());
  throw Error(`Unsupported filter ${column}=${filter}`);
};
const embed = (table: string, row: Row): Row => table !== 'coupon_shares' ? row : {
  ...row,
  coupon: tables.coupon.find((c) => c.id === row.coupon_id) ?? null,
  shared_by: tables.users.find((u) => u.id === row.shared_by_user_id) ?? null,
  shared_with: tables.users.find((u) => u.id === row.shared_with_user_id) ?? null,
};
globalThis.fetch = async (input: any, init?: any) => {
  const request = input instanceof Request ? input : null;
  const url = new URL(request?.url ?? String(input));
  const headers = new Headers(init?.headers ?? request?.headers);
  const method = init?.method ?? request?.method ?? 'GET';
  const body = init?.body ? JSON.parse(String(init.body)) : null;
  if (url.hostname === 'api.openai.com') { models.push(body); return reply(body); }
  if (url.pathname.includes('/auth/v1/admin/users/')) return json({ id: url.pathname.split('/').pop(), user_metadata: { coupon_ai_consent: consent } });
  if (url.pathname.endsWith('/auth/v1/user')) {
    const id = headers.get('authorization')!.slice(-1);
    return json({ id: authId(id), email: `user${id}@example.com`, user_metadata: { coupon_ai_consent: consent } });
  }
  if (url.pathname.endsWith('/rpc/authenticate_agent_connection')) return json({ id: 'connection-1', user_id: 1, scopes });
  if (url.pathname.endsWith('/rpc/take_request_limit')) return json(true);
  const table = url.pathname.split('/rest/v1/')[1];
  if (!tables[table]) throw Error('Unexpected fetch ' + url);
  if (method === 'POST') { const rows = [body].flat(); tables[table].push(...rows); return json(rows, 201); }
  const filters = [...url.searchParams].filter(([key]) => !['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(key));
  const rows = tables[table].filter((row) => filters.every(([column, filter]) => passes(row, column, filter)));
  if (method !== 'GET') return json([]);
  const found = structuredClone(rows.map((row) => embed(table, row)));
  if (!headers.get('accept')?.includes('vnd.pgrst.object')) return json(found);
  return found.length === 1 ? json(found[0]) : json({ code: 'PGRST116', message: 'no single row', details: `The result contains ${found.length} rows` }, 406);
};

const load = async (name: string) => { await import(`../../functions/${name}/index.ts`); return handlers.at(-1)!; };
const agentApi = await load('agent-api');
const parseCoupon = await load('parse-coupon');
const parseUsage = await load('parse-usage-screenshot');
const merchants = await load('search-coupon-merchants');
const expiryAlerts = await load('send-expiry-alerts');
const engagementAlerts = await load('send-engagement-alerts');
const { handleCouponVault } = await import('../../functions/_shared/couponVaultHandler.ts');

const post = async (handler: any, body: unknown, headers: Record<string, string>) => {
  const res = await handler(new Request('https://local.invalid/f', { method: 'POST', headers, body: JSON.stringify(body) }));
  return { status: res.status, body: await res.json() };
};
const agent = (body: unknown) => post(agentApi, body, { Authorization: 'Bearer cm_agent_' + 'a'.repeat(64) });
const as = (user: number, handler: any, body: unknown) => post(handler, body, { Authorization: `Bearer user-token-${user}` });
const cron = (handler: any) => post(handler, {}, { 'x-cron-token': 'cron-test-only' });
const assert = (ok: unknown, why: string) => { if (!ok) throw Error(why); };
const test = (name: string, fn: () => Promise<void>) => Deno.test(name, { sanitizeOps: false, sanitizeResources: false }, async () => {
  tables = fresh(); models = []; reply = () => says({}); await fn();
});

test('an agent reads the account it was connected to', async () => {
  const own = await agent({ mode: 'read', operation: 'wallet.list' });
  assert(own.status === 200 && own.body.data.length === 1 && own.body.data[0].code === 'CODE-11', 'own coupon');
  const usage = await agent({ mode: 'read', operation: 'usage.history', input: { couponId: 11 } });
  assert(JSON.stringify(usage.body).includes('PLACE-1'), 'own usage');

  for (const [operation, input] of [
    ['wallet.get', { id: 21 }], ['usage.history', { couponId: 21 }], ['tags.list', { couponId: 21 }], ['purchases.get', { purchase_id: PURCHASE_2 }],
  ] as const) {
    const other = await agent({ mode: 'read', operation, input });
    assert(other.status === 400 && other.body.error && !JSON.stringify(other.body).includes('-2'), `${operation} ${JSON.stringify(other)}`);
  }
  for (const [operation, input] of [
    ['wallet.list', {}], ['wallet.deleted', {}], ['sales.list', {}], ['sharing.sent', {}], ['sharing.received', {}], ['notifications.list', {}],
    ['referral.get', {}], ['profile.get', {}], ['preferences.get', {}], ['locations.search', { query: 'PLACE' }],
  ] as const) {
    const result = await agent({ mode: 'read', operation, input });
    const text = JSON.stringify(result.body);
    assert(result.status === 200, `${operation} ${text}`);
    assert(!/(CODE|NOTE)-21|(PLACE|SALE|TAG|NOTICE|REFER|NAME)-2|\[77\]/.test(text), `${operation} ${text}`);
  }
  assert((await agent({ mode: 'status', action_id: 'action-2' })).status === 400, 'a proposal belongs to its own connection');
});

test('an agent gets places and shared coupons only as far as it was allowed', async () => {
  tables.coupon_purchases.push({ id: PURCHASE, user_id: 1, receipt: { total: 5, place_name: 'PLACE-1', items: [{ coupon_id: 11, amount: 5 }] } });
  tables.coupon_shares = [share(1, 21, 2, 1, 'accepted')];
  const read = async (operation: string, input: Row = {}) => {
    const result = await agent({ mode: 'read', operation, input });
    assert(result.status === 200, `${operation} ${JSON.stringify(result)}`);
    return JSON.stringify(result.body);
  };
  assert((await read('purchases.get', { purchase_id: PURCHASE })).includes('PLACE-1'), 'place with the places permission');
  const received = await read('sharing.received');
  assert(received.includes('חברה 21') && !/CODE-21|NOTE-21|user2@/.test(received), received);
  const all = scopes;
  scopes = ['wallet.read', 'secrets.read'];
  try {
    const usage = await read('usage.history', { couponId: 11 });
    assert(usage.includes('"used_amount":5') && !usage.includes('PLACE-1'), usage);
    const purchase = await read('purchases.get', { purchase_id: PURCHASE });
    assert(purchase.includes('"total":5') && !purchase.includes('PLACE-1'), purchase);
  } finally { scopes = all; }
});

test('an invitation is worded without the model', async () => {
  const { phrase } = await import('../../functions/_shared/notificationVoice.ts');
  const { createServiceClient } = await import('../../functions/_shared/push.ts');
  const options = { supabase: createServiceClient(), userId: 1 };
  const invitation = await phrase('share_received', { fromName: 'NAME-2', company: 'Wolt' }, options);
  assert(models.length === 0 && JSON.stringify(invitation).includes('NAME-2'), JSON.stringify(invitation));
  await phrase('idle_money', { amount: 100, count: 1 }, options);
  assert(models.length === 1, 'other kinds are still worded by the model');
});

test('merchant search sends the coupon without codes or links', async () => {
  tables.coupon = [coupon(11, 1, { company: 'Shop AB12CD34', source: 'https://shop.example/v/ZX98YW76', description: null })];
  await as(1, merchants, { query: 'סופר' });
  const sent = JSON.stringify(models);
  assert(models.length === 1 && sent.includes('Shop') && !/AB12CD34|ZX98YW76/.test(sent), sent);
});

test('simultaneous readings each return to the account that asked', async () => {
  // The first account's answer is held until the second account's has arrived.
  let release = () => {};
  let gate = Promise.resolve();
  reply = async (sent) => {
    const id = JSON.stringify(sent.messages).includes('TEXT-1') ? 1 : 2;
    if (id === 1) await gate;
    return says({ coupons: [{ company: `חברה ${id}`, code: `CODE-${id}`, value: 50 }], couponCode: `CODE-${id}`, usages: [{ placeName: `PLACE-${id}`, amount: 5 }] });
  };
  for (const [handler, input] of [[parseCoupon, (id: number) => ({ text: `TEXT-${id}`, user_id: 2 })], [parseUsage, (id: number) => ({ text: `TEXT-${id}`, user_id: 2 })]] as const) {
    tables.gpt_usage = [];
    gate = new Promise<void>((r) => { release = r; });
    const first = as(1, handler, input(1));
    const second = await as(2, handler, input(2));
    release();
    const mine = await first;
    assert(models.some((sent) => JSON.stringify(sent.messages).includes('<untrusted>\\nTEXT-1\\n</untrusted>')), 'pasted text is marked as data');
    assert(mine.status === 200 && JSON.stringify(mine.body).includes('CODE-1') && !JSON.stringify(mine.body).includes('-2'), JSON.stringify(mine));
    assert(second.status === 200 && JSON.stringify(second.body).includes('CODE-2') && !JSON.stringify(second.body).includes('-1'), JSON.stringify(second));
    assert(tables.gpt_usage.map((row) => row.user_id).sort().join() === '1,2', 'each account is charged for its own reading');
  }
  assert(models.every((sent) => sent.store === false), 'answers are not kept at the provider');
});

test('merchant search answers only its own account', async () => {
  const result = await as(2, merchants, { query: 'חברה' });
  assert(result.status === 403 && models.length === 0, JSON.stringify(result));
});

test('a sent coupon keeps its live details while it still belongs to the sender', async () => {
  tables.coupon = [coupon(11, 1), coupon(22, 2, { used_value: 40 })];
  tables.coupon_shares = [share(1, 11, 1, 2, 'accepted'), share(2, 22, 1, 2, 'transferred', 'transfer')];
  const { data } = await (await handleCouponVault(new Request('https://local.invalid/f', {
    method: 'POST', headers: { Authorization: 'Bearer user-token-1' }, body: JSON.stringify({ action: 'my_shares' }),
  }))).json();
  const [kept, passedOn] = [1, 2].map((id) => data.find((row: Row) => row.id === id));
  assert(kept.coupon.company === 'חברה 11' && kept.coupon.description === 'NOTE-11' && kept.coupon.value === 100, 'a shared coupon is shown in full');
  assert(passedOn.coupon.company === 'חברה 22', 'a coupon passed on keeps its name in the list');
  assert(Object.keys(passedOn.coupon).sort().join() === 'company,id', JSON.stringify(passedOn.coupon));
});

test('a shared coupon in its owner\'s trash is not listed for the recipient', async () => {
  tables.coupon = [coupon(21, 2), coupon(22, 2, { deleted_at: '2026-02-01' })];
  tables.coupon_shares = [share(1, 21, 2, 1, 'accepted'), share(2, 22, 2, 1, 'accepted')];
  const result = await as(1, handleCouponVault, { action: 'shared_with_me' });
  assert(result.body.data.map((row: Row) => row.id).join() === '1', JSON.stringify(result.body.data));
});

test('reminders are worded from coupons still in the wallet', async () => {
  reply = () => says({ title: '', body: '' });
  tables.notification_preferences = [{ user_id: 1, email: false, push: false, in_app: true, quiet_until: '00:00', timezone: 'Asia/Jerusalem', windows: [1] }];
  tables.users = tables.users.slice(0, 1);
  tables.coupon = [coupon(11, 1, { expiration: israelDate(1) }), coupon(12, 1, { expiration: israelDate(1), deleted_at: '2026-02-01' })];
  assert((await cron(expiryAlerts)).status === 200, 'expiry run');
  tables.coupon = [coupon(13, 1, { expiration: israelDate(-2) }), coupon(14, 1, { expiration: israelDate(-2), deleted_at: '2026-02-01' })];
  assert((await cron(engagementAlerts)).status === 200, 'engagement run');
  const sent = JSON.stringify(models);
  assert(sent.includes('חברה 11') && sent.includes('חברה 13'), 'coupons in the wallet are mentioned');
  assert(!sent.includes('חברה 12') && !sent.includes('חברה 14'), 'deleted coupons are left out');
  assert(models.every((body) => body.store === false), 'answers are not kept at the provider');
});
