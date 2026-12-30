// Isolated request tests for the abuse fixes. Database, Auth and mail are
// replaced by fixtures; nothing leaves the process.
//   deno test --no-lock --allow-env --allow-net --allow-read --config supabase/tests/security/deno.json supabase/tests/security/
const handlers: Array<(req: Request) => Promise<Response>> = [];
(Deno as any).serve = (fn: any) => { handlers.push(fn); return {}; };
const env: Record<string, string> = {
  SUPABASE_URL: 'https://local.invalid', SUPABASE_SERVICE_ROLE_KEY: 'service-test-only', SUPABASE_ANON_KEY: 'anon-test-only',
  BREVO_API_KEY: 'test-only', OPENAI_API_KEY: 'test-only', SSRF_ALLOWED_HOSTS: 'api.brevo.com,exp.host,api.openai.com',
  // The reset endpoint waits out a response floor; the timing test sets its own.
  RESET_TIMING_FLOOR_MS: '0',
};
for (const [key, value] of Object.entries(env)) Deno.env.set(key, value);

const state = {
  limited: false, share: null as null | { id: number }, aal: 'aal1', admin: true, confirmed: null as string | null,
  linked: '00000000-0000-4000-8000-000000000002' as string | null, events: new Set<string>(),
  // The legacy hash on the application row. Null means retired: Auth owns the password now.
  password: null as string | null,
  // What Auth says about the address: which row it mints for, which one the
  // lookup finds, and whether it already has a row at all.
  mintedId: '00000000-0000-4000-8000-000000000002',
  authByEmail: null as string | null,
  authOwner: 2,
  createFails: false,
  // What the verified token says the caller's address is.
  authEmail: 'caller@example.com',
  // Rows an address lookup finds. Null keeps the single default row below.
  userRows: null as any[] | null,
  // Rows the case-insensitive fallback finds.
  looseRows: null as any[] | null,
};
let resets: any[] = [], resetFails = false, minted = false;
let mails: any[] = [], links: any[] = [], usage: any[] = [], pages = 0, models = 0;
let creates: any[] = [], userPatches: any[] = [];
let rpcKeys: string[] = [], userQueries: string[] = [];
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = async (input: any, init?: any) => {
  const url = decodeURIComponent(String(input instanceof Request ? input.url : input));
  const body = init?.body ? JSON.parse(String(init.body)) : null;
  if (url.includes('/rpc/take_request_limit')) { rpcKeys.push(body?.p_key_hash); return json(!state.limited); }
  if (url.includes('/rpc/auth_user_id_by_email')) return json(state.authByEmail);
  if (url.endsWith('/auth/v1/admin/users') && init?.method === 'POST') {
    creates.push(body);
    return state.createFails
      ? json({ code: 422, msg: 'User already registered', message: 'User already registered' }, 422)
      : json({ id: state.mintedId, email: body?.email });
  }
  if (url.includes('/auth/v1/admin/generate_link')) { minted = true; links.push(body); return json({ id: state.mintedId, email: body.email, email_otp: '123456', action_link: 'https://x', hashed_token: 'h' }); }
  if (url.includes('/auth/v1/admin/users/') && init?.method === 'PUT') {
    // Like Auth: a new password voids every code minted before it.
    minted = false; resets.push(body); return resetFails ? json({ message: 'down' }, 500) : json({ id: state.mintedId });
  }
  if (url.includes('/auth/v1/admin/users/')) return json({ id: state.mintedId, email: 'victim@example.com', email_confirmed_at: state.confirmed });
  if (url.includes('/auth/v1/admin/users')) {
    const users = state.authByEmail ? [{ id: state.authByEmail, email: 'victim@example.com' }] : [];
    return json({ users, aud: 'authenticated' });
  }
  if (url.includes('/auth/v1/user')) return json({ id: 'auth-1', email: state.authEmail, user_metadata: { coupon_ai_consent: { granted: true, version: 'coupon-openai-v1', provider: 'openai', updatedAt: '2026-01-01' } } });
  if (url.includes('api.openai.com')) { models += 1; return json({ usage: { total_tokens: 5 }, choices: [{ message: { content: '{"coupons":[]}' } }] }); }
  if (url.includes('page.example.com')) { pages += 1; return new Response(url.includes('huge') ? 'x'.repeat(3_100_000) : '<p>hello</p>', { headers: { 'Content-Type': 'text/html' } }); }
  if (url.includes('/rest/v1/gpt_usage')) { usage.push(body); return json(null, 201); }
  if (url.includes('api.brevo.com')) { mails.push({ ...body, minted });  return json({ messageId: '1' }); }
  if (url.includes('/rest/v1/users')) {
    if (init?.method === 'PATCH') { userPatches.push(body); return new Response(null, { status: 204 }); }
    // The caller's own row, resolved by the link rather than by the address.
    if (url.includes('auth_user_id=eq.auth-1')) return json({ id: 1, public_id: 'u1', email: 'caller@example.com', is_admin: state.admin, is_deleted: false, first_name: 'א', auth_user_id: 'auth-1' });
    // "Which application row owns this Auth user?"
    if (url.includes('select=id&')) return json({ id: state.authOwner });
    // An address lookup reads a list (limit=2), so two rows for one address
    // cannot throw where the caller expects a single row.
    if (url.includes('limit=2')) {
      userQueries.push(url);
      if (url.includes('email=ilike.')) return json(state.looseRows ?? []);
      if (state.userRows) return json(state.userRows);
      if (url.includes('nobody@example.com')) return json([]);
      return json([{ id: 2, public_id: 'u2', email: 'victim@example.com', first_name: 'ב', auth_user_id: state.linked, password: state.password, is_confirmed: true, is_deleted: false }]);
    }
    if (url.includes('caller@example.com')) return json({ id: 1, public_id: 'u1', email: 'caller@example.com', is_admin: state.admin, is_deleted: false, first_name: 'א' });
    if (url.includes('nobody@example.com')) return json([]);
    return json({ id: 2, public_id: 'u2', email: 'victim@example.com', first_name: 'ב', auth_user_id: state.linked, password: state.password, is_confirmed: true, is_deleted: false });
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
const legacyLogin = await load('legacy-login');
const emails = await load('send-emails');
const notify = await load('notify-event');
const parse = await load('parse-coupon');

const token = () => `x.${btoa(JSON.stringify({ aal: state.aal }))}.x`;
const call = async (handler: any, body: unknown, signedIn = false) => {
  mails = []; links = []; resets = []; usage = []; pages = 0; models = 0; creates = []; userPatches = [];
  rpcKeys = []; userQueries = [];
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


// ---------------------------------------------------------------------------
// Auth identity and the legacy password. The legacy hash is a Flask-era
// credential that Auth never touched, so a reset used to leave it working.
// ---------------------------------------------------------------------------

/** A Werkzeug `pbkdf2:sha256:<iterations>$salt$hex` hash, one iteration so the test stays fast. */
const werkzeugHash = async (password: string, salt = 'testsalt', iterations = 1): Promise<string> => {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: encoder.encode(salt), iterations },
    key,
    16 * 8,
  );
  const hex = Array.from(new Uint8Array(bits)).map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `pbkdf2:sha256:${iterations}$${salt}$${hex}`;
};

Deno.test('a reset retires the legacy hash: the old password stops working', options, async () => {
  state.password = await werkzeugHash('old-password');
  state.linked = null;
  const before = await call(legacyLogin, { email: 'victim@example.com', password: 'old-password' });
  same([before.status, typeof before.body.token_hash, creates.length], [200, 'string', 1], 'the legacy hash signs in, and an Auth row is created for it');

  // The owner reset the password. Auth owns the credential now, and the
  // migration cleared the hash on the application row.
  state.password = null;
  const after = await call(legacyLogin, { email: 'victim@example.com', password: 'old-password' });
  same([after.status, after.body.token_hash], [401, undefined], 'the old password is refused');
});

Deno.test('a legacy account with no Auth row still gets a reset mail', options, async () => {
  state.linked = null;
  const result = await call(reset, { email: 'victim@example.com' });
  same([result.status, result.body, creates.length, mails.length], [200, { sent: true }, 1, 1], 'row created and mail sent');
  same(
    [creates[0]?.email_confirm, creates[0]?.user_metadata?.legacy_user_id, userPatches.length],
    [true, 2, 1],
    'the created row is confirmed and linked to the application row',
  );
  same(links.at(-1)?.type, 'recovery', 'a recovery link, not a magic link');
});

Deno.test('a session minted for another Auth user is never handed out', options, async () => {
  state.password = await werkzeugHash('old-password');
  state.confirmed = '2026-01-01';
  state.linked = '00000000-0000-4000-8000-00000000000a';
  state.mintedId = '00000000-0000-4000-8000-00000000000b';
  const wrong = await call(legacyLogin, { email: 'victim@example.com', password: 'old-password' });
  same([wrong.status, wrong.body.token_hash], [500, undefined], 'a link minted for another row is refused');

  state.mintedId = '00000000-0000-4000-8000-00000000000a';
  const right = await call(legacyLogin, { email: 'victim@example.com', password: 'old-password' });
  same([right.status, typeof right.body.token_hash], [200, 'string'], 'the linked row still signs in');
  state.linked = '00000000-0000-4000-8000-000000000002';
  state.mintedId = '00000000-0000-4000-8000-000000000002';
  state.confirmed = null;
});

Deno.test('an unconfirmed Auth row is made safe before a session is minted for it', options, async () => {
  state.password = await werkzeugHash('old-password');
  state.linked = null;
  state.confirmed = null;
  state.createFails = true;
  state.authByEmail = '00000000-0000-4000-8000-000000000002';
  const result = await call(legacyLogin, { email: 'victim@example.com', password: 'old-password' });
  same([result.status, typeof result.body.token_hash], [200, 'string'], 'signs in');
  const rotation = resets.at(-1) ?? {};
  same(
    [resets.length, rotation.email_confirm, typeof rotation.password === 'string' && rotation.password.length > 20],
    [1, true, true],
    'the password it was registered with is replaced, and the row is confirmed, before the token',
  );
  state.createFails = false;
  state.authByEmail = null;
});

Deno.test('an Auth row that already belongs to another account is not adopted', options, async () => {
  state.password = await werkzeugHash('old-password');
  state.linked = null;
  state.createFails = true;
  state.authByEmail = '00000000-0000-4000-8000-000000000002';
  state.authOwner = 3;
  const result = await call(legacyLogin, { email: 'victim@example.com', password: 'old-password' });
  same([result.status, result.body.token_hash, resets.length, links.length], [500, undefined, 0, 0], 'refused, and the row is left alone');
  state.authOwner = 2;
  state.createFails = false;
  state.authByEmail = null;
});

Deno.test('a token resolves to its own row after the address changed', options, async () => {
  // The account's address moved on the Auth side, so nothing matches it by
  // email any more. Resolving by address used to pick up whichever row did
  // match, which was somebody else's.
  state.authEmail = 'moved@example.com';
  state.aal = 'aal2';
  state.admin = true;
  const result = await call(emails, { mode: 'test', to: 'x@example.com' }, true);
  same([result.status, mails.length], [200, 1], 'the caller is still resolved, and still an admin');
  state.authEmail = 'caller@example.com';
  state.aal = 'aal1';
});

// ---------------------------------------------------------------------------
// Two oracles the auth path used to leak: which row an address belongs to, and
// whether the address has an account at all.
// ---------------------------------------------------------------------------

Deno.test('two rows for one address are answered calmly, not with a 500', options, async () => {
  // The database has no lowercase unique index, so two rows for one address is
  // a state it can be in. maybeSingle() threw on it, which turned a duplicate
  // into a 500 that an unknown address never produced.
  state.linked = '00000000-0000-4000-8000-000000000002';
  state.userRows = [
    { id: 5, email: 'victim@example.com', first_name: 'א', auth_user_id: state.linked, is_deleted: false },
    { id: 9, email: 'victim@example.com', first_name: 'ב', auth_user_id: null, is_deleted: false },
  ];
  const result = await call(reset, { email: 'victim@example.com' });
  state.userRows = null;
  same([result.status, result.body, links.length], [200, { sent: true }, 1], 'one row is chosen and the mail goes out');
  same(creates.length, 0, 'the second row is not treated as a new account');
});

Deno.test('a deleted row does not shadow the live one with the same address', options, async () => {
  state.linked = '00000000-0000-4000-8000-000000000002';
  state.userRows = [
    { id: 3, email: 'victim@example.com', first_name: 'x', auth_user_id: null, is_deleted: true },
    { id: 8, email: 'victim@example.com', first_name: 'y', auth_user_id: state.linked, is_deleted: false },
  ];
  const result = await call(reset, { email: 'victim@example.com' });
  state.userRows = null;
  same([result.status, result.body, links.length, creates.length], [200, { sent: true }, 1, 0], 'the live row is the one used');
});

Deno.test('an address is matched literally, not as a LIKE pattern', options, async () => {
  // `_` is a wildcard to LIKE. Unescaped, this address matched other people's
  // rows, and their first name went out on the mail.
  state.userRows = [];
  state.looseRows = [];
  const result = await call(reset, { email: 'vic_tim@example.com' });
  state.userRows = null;
  state.looseRows = null;
  same([result.status, result.body, creates.length], [200, { sent: true }, 0], 'the answer is unchanged and nothing is created');
  const loose = userQueries.filter((url) => url.includes('email=ilike.'));
  if (loose.length !== 1) throw Error(`expected one fallback lookup, saw ${loose.length}`);
  if (!loose[0].includes('ilike.vic\\_tim@example.com')) throw Error(`the pattern was not escaped: ${loose[0]}`);
});

Deno.test('an unknown address waits as long as a known one', options, async () => {
  // Auth hashes a password on the row it creates or rewrites, so the known
  // address used to answer 140 ms - 1.3 s later than an unknown one. Both
  // bodies were already identical; the clock was not.
  Deno.env.set('RESET_TIMING_FLOOR_MS', '120');
  const timed = async (email: string) => {
    const started = performance.now();
    const result = await call(reset, { email });
    return { ms: performance.now() - started, body: result.body, status: result.status };
  };
  const known = await timed('victim@example.com');
  const unknown = await timed('nobody@example.com');
  Deno.env.set('RESET_TIMING_FLOOR_MS', '0');
  same([known.status, known.body], [200, { sent: true }], 'known');
  same([unknown.status, unknown.body], [200, { sent: true }], 'unknown');
  if (known.ms < 110) throw Error(`the known address answered in ${known.ms.toFixed(0)} ms, under the floor`);
  if (unknown.ms < 110) throw Error(`the unknown address answered in ${unknown.ms.toFixed(0)} ms, under the floor`);
});

Deno.test('a /64 of IPv6 addresses is one caller, and IPv4 stays whole', options, async () => {
  const sha256Hex = async (value: string) => {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
    return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, '0')).join('');
  };
  const login = async (ip: string) => {
    const res = await legacyLogin(new Request('https://local.invalid/f', {
      method: 'POST',
      body: JSON.stringify({ email: 'victim@example.com', password: 'wrong-password' }),
      headers: { 'cf-connecting-ip': ip },
    }));
    return res.status;
  };

  rpcKeys = [];
  await login('2001:db8:1:2:aaaa:bbbb:cccc:1');
  await login('2001:db8:1:2:1111:2222:3333:4444');
  const grouped = await sha256Hex('login:ip:2001:db8:1:2::/64');
  same(rpcKeys.filter((key) => key === grouped).length, 2, 'both addresses count against the /64');
  same(rpcKeys.filter((key) => key === grouped).length === rpcKeys.length, false, 'and the raw address is not the key');

  rpcKeys = [];
  await login('203.0.113.9');
  same(rpcKeys.includes(await sha256Hex('login:ip:203.0.113.9')), true, 'an IPv4 address is its own key');

  rpcKeys = [];
  await login('203.0.113.10');
  same(rpcKeys.includes(await sha256Hex('login:ip:203.0.113.10')), true, 'and a neighbour is not merged into it');
});
