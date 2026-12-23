// Isolated request tests for the vault's launch and save paths. Database, Auth
// and Expo are fixtures; nothing leaves the process.
for (const [key, value] of Object.entries({
  SUPABASE_URL: 'https://local.invalid', SUPABASE_SERVICE_ROLE_KEY: 'service-test-only', SUPABASE_ANON_KEY: 'anon-test-only',
  ENCRYPTION_KEY: 'A'.repeat(43) + '=', SSRF_ALLOWED_HOSTS: 'exp.host',
})) Deno.env.set(key, value);

const { handleCouponVault } = await import('../../functions/_shared/couponVaultHandler.ts');
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const assert = (ok: unknown, why: string) => { if (!ok) throw Error(why); };
const options = { sanitizeOps: false, sanitizeResources: false };

let asked: string[] = [];
let respond: (table: string) => Promise<Response>;
globalThis.fetch = (input: any) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url.includes('/auth/v1/user')) return Promise.resolve(json({ id: 'auth-1', email: 'one@example.com' }));
  if (url.includes('/rest/v1/users')) return Promise.resolve(json({ id: 1, public_id: 'user1', email: 'one@example.com', is_admin: false, is_deleted: false }));
  const table = url.includes('exp.host') ? 'expo' : new URL(url).pathname.split('/').pop()!;
  asked.push(table);
  return respond(table);
};
const vault = (body: unknown) => handleCouponVault(new Request('https://local.invalid/functions/v1/coupon-vault', {
  method: 'POST', headers: { Authorization: 'Bearer user-token' }, body: JSON.stringify(body),
}));
const until = async (ready: () => boolean, why: string) => {
  for (let i = 0; i < 200 && !ready(); i += 1) await new Promise((r) => setTimeout(r, 10));
  assert(ready(), why);
};

Deno.test('the wallet list asks for owned and shared coupons together', options, async () => {
  asked = [];
  let release = () => {};
  const gate = new Promise<void>((r) => { release = r; });
  respond = async (table) => {
    await gate;
    return table === 'coupon'
      ? json([{ id: 1, company: 'A', code: 'one', date_added: '2026-01-02' }])
      : json([{ coupon: { id: 2, company: 'B', code: 'two', date_added: '2026-01-01', deleted_at: null } },
              { coupon: { id: 3, company: 'C', code: 'three', date_added: '2026-01-03', deleted_at: '2026-02-01' } }]);
  };
  const pending = vault({ action: 'list' });
  await until(() => asked.length === 2, 'the second read waited for the first');
  release();
  const { data } = await (await pending).json();
  assert(data.length === 2 && data[0].id === 1 && data[1].id === 2, 'own coupon and live share, newest first');
  assert(data[0].is_shared_with_me === false && data[1].is_shared_with_me === true, 'share flag');
});

Deno.test('a failed shares read fails the list instead of hiding coupons', options, async () => {
  respond = (table) => Promise.resolve(table === 'coupon' ? json([]) : json({ message: 'down' }, 500));
  assert((await vault({ action: 'list' })).status >= 400, 'error is reported');
});

Deno.test('saving a coupon does not wait for Expo when the runtime can finish it later', options, async () => {
  asked = [];
  let release = () => {};
  const gate = new Promise<void>((r) => { release = r; });
  respond = async (table) => {
    if (table === 'coupon') return json({ id: 5, company: 'A', code: 'one' }, 201);
    if (table === 'push_subscriptions') return json([{ expo_token: 'ExponentPushToken[test]' }]);
    await gate;
    return json({ data: [{ status: 'ok' }] });
  };
  const background: Promise<unknown>[] = [];
  (globalThis as any).EdgeRuntime = { waitUntil: (task: Promise<unknown>) => { background.push(task); } };
  try {
    const response = await vault({ action: 'create', coupon: { company: 'A', code: 'one' } });
    assert(response.status === 201, 'saved');
    assert(background.length === 1, 'the push was handed to the runtime');
    release();
    await background[0];
    assert(asked.includes('expo'), 'the push still goes out');
  } finally {
    delete (globalThis as any).EdgeRuntime;
  }
});

Deno.test('without waitUntil the push is finished before answering', options, async () => {
  asked = [];
  respond = (table) => Promise.resolve(table === 'coupon' ? json({ id: 5, company: 'A', code: 'one' }, 201)
    : table === 'push_subscriptions' ? json([{ expo_token: 'ExponentPushToken[test]' }]) : json({ data: [{ status: 'ok' }] }));
  assert((await vault({ action: 'create', coupon: { company: 'A', code: 'one' } })).status === 201, 'saved');
  assert(asked.includes('expo'), 'sent');
});

Deno.test('the vault does not load the web push library', options, async () => {
  for (const file of ['couponVaultHandler.ts', 'expoPush.ts']) {
    const source = await Deno.readTextFile(new URL(`../../functions/_shared/${file}`, import.meta.url));
    assert(!/from ['"](npm:web-push|\.\/push\.ts)/.test(source), `${file} pulls in web-push`);
  }
});
