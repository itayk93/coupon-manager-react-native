// Isolated request tests for the abuse fixes. Database, Auth and mail are
// replaced by fixtures; nothing leaves the process.
//   deno test --no-lock --allow-env --allow-net --allow-read --config supabase/tests/security/deno.json supabase/tests/security/
const handlers: Array<(req: Request) => Promise<Response>> = [];
(Deno as any).serve = (fn: any) => { handlers.push(fn); return {}; };
const env: Record<string, string> = {
  SUPABASE_URL: 'https://local.invalid', SUPABASE_SERVICE_ROLE_KEY: 'service-test-only', SUPABASE_ANON_KEY: 'anon-test-only',
  BREVO_API_KEY: 'test-only', OPENAI_API_KEY: 'test-only', SSRF_ALLOWED_HOSTS: 'api.brevo.com,exp.host,api.openai.com',
};
for (const [key, value] of Object.entries(env)) Deno.env.set(key, value);

const state = {
  limited: false, share: null as null | { id: number }, aal: 'aal1', admin: true, confirmed: null as string | null,
  linked: '00000000-0000-4000-8000-000000000002' as string | null, events: new Set<string>(),
};
let resets: any[] = [], resetFails = false, minted = false;
let mails: any[] = [], links: any[] = [], usage: any[] = [], pages = 0, models = 0;
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = async (input: any, init?: any) => {
  const url = decodeURIComponent(String(input instanceof Request ? input.url : input));
  const body = init?.body ? JSON.parse(String(init.body)) : null;
  if (url.includes('/rpc/take_request_limit')) return json(!state.limited);
  if (url.includes('/auth/v1/admin/generate_link')) { minted = true; links.push(body); return json({ id: '00000000-0000-4000-8000-000000000002', email: body.email, email_otp: '123456', action_link: 'https://x', hashed_token: 'h' }); }
  if (url.includes('/auth/v1/admin/users/') && init?.method === 'PUT') {
    // Like Auth: a new password voids every code minted before it.
    minted = false; resets.push(body); return resetFails ? json({ message: 'down' }, 500) : json({ id: '00000000-0000-4000-8000-000000000002' });
  }
  if (url.includes('/auth/v1/admin/users/')) return json({ id: '00000000-0000-4000-8000-000000000002', email: 'victim@example.com', email_confirmed_at: state.confirmed });
  if (url.includes('/auth/v1/user')) return json({ id: 'auth-1', email: 'caller@example.com', user_metadata: { coupon_ai_consent: { granted: true, version: 'coupon-openai-v1', provider: 'openai', updatedAt: '2026-01-01' } } });
  if (url.includes('api.openai.com')) { models += 1; return json({ usage: { total_tokens: 5 }, choices: [{ message: { content: '{"coupons":[]}' } }] }); }
  if (url.includes('page.example.com')) { pages += 1; return new Response(url.includes('huge') ? 'x'.repeat(3_100_000) : '<p>hello</p>', { headers: { 'Content-Type': 'text/html' } }); }
  if (url.includes('/rest/v1/gpt_usage')) { usage.push(body); return json(null, 201); }
  if (url.includes('api.brevo.com')) { mails.push({ ...body, minted });  return json({ messageId: '1' }); }
  if (url.includes('/rest/v1/users')) {
    if (url.includes('caller@example.com')) return json({ id: 1, public_id: 'u1', email: 'caller@example.com', is_admin: state.admin, is_deleted: false, first_name: 'א' });
    if (url.includes('nobody@example.com')) return json([]);
    return json({ id: 2, public_id: 'u2', email: 'victim@example.com', first_name: 'ב', auth_user_id: state.linked });
  }
  if (url.includes('/rest/v1/coupon_shares')) return json(state.share ? [state.share] : []);
  if (url.includes('/rest/v1/coupon')) return json({ id: 7, user_id: 1, company: 'X' });
  if (url.includes('/rest/v1/notification_events')) {
    if (state.events.has(body.dedupe_key)) return json({ code: '23505', message: 'duplicate' }, 409);
    state.events.add(body.dedupe_key); return json(null, 201);
  }
  if (url.includes('/rest/v1/')) return json([]);
  throw Error('Unexpected fetch ' + url);
};
const load = async (name: string) => { await import(`../../functions/${name}/index.ts`); return handlers.at(-1)!; };
const verification = await load('send-verification-code');
const reset = await load('send-password-reset');
const emails = await load('send-emails');
const notify = await load('notify-event');
const parse = await load('parse-coupon');

const token = () => `x.${btoa(JSON.stringify({ aal: state.aal }))}.x`;
const call = async (handler: any, body: unknown, signedIn = false) => {
  mails = []; links = []; resets = []; usage = []; pages = 0; models = 0;
  const res = await handler(new Request('https://local.invalid/f', { method: 'POST', body: JSON.stringify(body), headers: signedIn ? { Authorization: `Bearer ${token()}` } : {} }));
  return { status: res.status, body: await res.json() };
};
const same = (actual: unknown, expected: unknown, why: string) => { if (JSON.stringify(actual) !== JSON.stringify(expected)) throw Error(`${why}: ${JSON.stringify(actual)}`); };
const options = { sanitizeOps: false, sanitizeResources: false };

Deno.test('sign-up never passes on a password chosen before the address is proven', options, async () => {
  const result = await call(verification, { mode: 'signup', email: 'victim@example.com', password: 'attacker-pass-1' });
  same([result.status, links.length, mails.length], [200, 2, 1], 'code sent');
  if (JSON.stringify(links).includes('attacker-pass-1') || links[0].password.length < 32) throw Error('caller password reached Auth');
});

Deno.test('a password already waiting on the address is replaced before the code is sent', options, async () => {
  for (const mode of ['signup', 'resend']) {
    await call(verification, { mode, email: 'victim@example.com' });
    same([resets.length, resets[0]?.password.length >= 32, mails.length, mails[0]?.minted], [1, true, 1, true], mode);
  }
  resetFails = true;
  const failed = await call(verification, { mode: 'signup', email: 'victim@example.com' });
  resetFails = false;
  same([failed.status, mails.length], [502, 0], 'no code goes out when the old password survives');
});

Deno.test('resend only serves a sign-up that is waiting', options, async () => {
  await call(verification, { mode: 'resend', email: 'victim@example.com' }); same([links.length, mails.length], [1, 1], 'waiting');
  const unknown = await call(verification, { mode: 'resend', email: 'nobody@example.com' });
  same([unknown.body, links.length, mails.length], [{ sent: true }, 0, 0], 'unknown address creates nothing');
  state.confirmed = '2026-01-01'; await call(verification, { mode: 'resend', email: 'victim@example.com' });
  same([links.length, mails.length], [0, 0], 'confirmed'); state.confirmed = null;
});

Deno.test('public mail stops at the limit', options, async () => {
  state.limited = true;
  for (const [handler, body] of [
    [verification, { mode: 'signup', email: 'victim@example.com' }], [reset, { email: 'victim@example.com' }],
    [emails, { mode: 'issue_report', subject: 'a', details: 'b' }], [emails, { mode: 'referral_application', full_name: 'a', email: 'b' }],
  ] as const) same([(await call(handler, body)).status, links.length, mails.length], [429, 0, 0], JSON.stringify(body));
  state.limited = false;
  same([(await call(emails, { mode: 'issue_report', subject: 'a', details: 'b' })).status, mails.length], [200, 1], 'form still works');
  same([(await call(reset, { email: 'victim@example.com' })).status, mails.length], [200, 1], 'reset still works');
});

Deno.test('a share is announced only when it exists, and once', options, async () => {
  const body = { event: 'share_received', couponId: 7, recipientEmail: 'victim@example.com' };
  same([(await call(notify, body, true)).body, mails.length], [{ skipped: 'no-pending-share' }, 0], 'no invitation');
  same((await call(notify, { ...body, recipientEmail: 'nobody@example.com' }, true)).body, { skipped: 'no-pending-share' }, 'no account looks the same');
  state.share = { id: 55 };
  await call(notify, body, true); same(mails.length, 1, 'real invitation');
  await call(notify, body, true); same(mails.length, 0, 'repeat');
});

Deno.test('admin mail needs the second factor', options, async () => {
  const body = { mode: 'test', to: 'x@example.com' };
  same([(await call(emails, body, true)).status, mails.length], [403, 0], 'aal1');
  state.aal = 'aal2'; same([(await call(emails, body, true)).status, mails.length], [200, 1], 'aal2');
  state.admin = false; same((await call(emails, body, true)).status, 403, 'not an admin');
});

Deno.test('AI attempts are counted before they run, private pages are never fetched', options, async () => {
  const text = 'קוד';
  const empty = await call(parse, { text, sourceUrl: 'https://page.example.com/a' }, true);
  same([empty.status, pages, models, usage.length], [422, 1, 1, 1], 'a call that found nothing is logged');
  const hidden = await call(parse, { text, sourceUrl: 'http://[::ffff:127.0.0.1]/' }, true);
  same([hidden.status, hidden.body.error, models], [422, 'כתובת האתר אינה ציבורית', 0], 'private address');
  const huge = await call(parse, { text, sourceUrl: 'https://page.example.com/huge' }, true);
  same([huge.status, huge.body.error], [422, 'עמוד האתר גדול מדי'], 'undeclared size');
  state.limited = true;
  same([(await call(parse, { text, sourceUrl: 'https://page.example.com/a' }, true)).status, pages, models], [429, 0, 0], 'over the cap');
  state.limited = false;
});
