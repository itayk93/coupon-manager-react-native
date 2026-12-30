// Server-side login for the legacy (Flask/Werkzeug) user table.
//
// Replaces the previous flow, where the browser fetched the password hash from
// public.users with the anon key and compared it locally. Here the hash never
// leaves the server, and the caller gets a real Supabase session, so RLS can
// finally be expressed in terms of auth.uid().
//
// The matching auth.users row is created lazily on first successful login and
// linked back to public.users.auth_user_id.

import { pbkdf2Async } from 'https://esm.sh/@noble/hashes@1.5.0/pbkdf2';
import { scryptAsync } from 'https://esm.sh/@noble/hashes@1.5.0/scrypt';
import { sha256, sha512 } from 'https://esm.sh/@noble/hashes@1.5.0/sha2';
import { utf8ToBytes } from 'https://esm.sh/@noble/hashes@1.5.0/utils';
import { corsHeadersFor, jsonResponse } from '../_shared/cors.ts';
import { adminClient, issueSessionToken } from '../_shared/session.ts';
import { extractClientIp, ipLimitKey } from '../_shared/clientIp.ts';
import { takeLimit } from '../_shared/requestLimit.ts';
import { findAppUserByEmail } from '../_shared/appUserLookup.ts';
import { isCanaryToken, reportCanaryTrip } from '../_shared/canary.ts';

const supabaseAdmin = adminClient();

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i += 1) result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return result === 0;
}

function isPositiveInteger(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

/** Verifies a Werkzeug `method$salt$hex` hash. Mirrors src/lib/werkzeug.ts. */
async function checkWerkzeugPasswordHash(storedHash: string, password: string): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 3) return false;

  const [methodSpec, salt, expectedHash] = parts;
  if (!methodSpec || !salt || !/^[a-f0-9]+$/i.test(expectedHash) || expectedHash.length % 2 !== 0) {
    return false;
  }

  const methodParts = methodSpec.split(':');
  const passwordBytes = utf8ToBytes(password);
  const saltBytes = utf8ToBytes(salt);
  const dkLen = expectedHash.length / 2;

  if (methodParts[0] === 'pbkdf2') {
    const digestName = methodParts[1] || 'sha256';
    const iterations = Number(methodParts[2] || 1000000);
    if (!isPositiveInteger(iterations)) return false;
    if (digestName !== 'sha256' && digestName !== 'sha512') return false;
    const derived = await pbkdf2Async(digestName === 'sha512' ? sha512 : sha256, passwordBytes, saltBytes, {
      c: iterations,
      dkLen,
    });
    return timingSafeEqual(toHex(derived), expectedHash);
  }

  if (methodParts[0] === 'scrypt') {
    const N = Number(methodParts[1] || 32768);
    const r = Number(methodParts[2] || 8);
    const p = Number(methodParts[3] || 1);
    if (!isPositiveInteger(N) || !isPositiveInteger(r) || !isPositiveInteger(p)) return false;
    const derived = await scryptAsync(passwordBytes, saltBytes, { N, r, p, dkLen });
    return timingSafeEqual(toHex(derived), expectedHash);
  }

  return false;
}

type LegacyUser = {
  id: number;
  public_id: string;
  email: string;
  password: string | null;
  first_name: string | null;
  last_name: string | null;
  is_admin: boolean | null;
  is_confirmed: boolean | null;
  is_deleted: boolean | null;
  auth_user_id: string | null;
};

const LEGACY_USER_COLUMNS =
  'id,public_id,email,password,first_name,last_name,is_admin,is_confirmed,is_deleted,auth_user_id';

const INVALID_CREDENTIALS = 'אימייל או סיסמה שגויים.';
const TOO_MANY_ATTEMPTS = 'יותר מדי ניסיונות התחברות. נסה שוב בעוד 15 דקות.';

const ATTEMPT_WINDOW_SECONDS = 15 * 60;

/**
 * Three limits, because each alone can be turned around. Per address and
 * network stops guessing; per network stops one password being tried across
 * many addresses; per address alone is set high, so a stranger cannot lock a
 * person out cheaply but a spread-out attack still ends.
 */
async function isThrottled(request: Request, email: string): Promise<boolean> {
  // The /64 an IPv6 subscriber owns, not the address it can change per request.
  const ip = ipLimitKey(extractClientIp(request));
  // One at a time, and a refusal stops the chain. Counting all three in
  // parallel let a caller the network limit had already turned away keep
  // spending `login:to:<email>`, so a single machine could hold any address
  // locked out by burning its 60 every window.
  if (!(await takeLimit(supabaseAdmin, `login:ip:${ip}`, 40, ATTEMPT_WINDOW_SECONDS))) return true;
  if (!(await takeLimit(supabaseAdmin, `login:${email}:${ip}`, 8, ATTEMPT_WINDOW_SECONDS))) return true;
  return !(await takeLimit(supabaseAdmin, `login:to:${email}`, 60, ATTEMPT_WINDOW_SECONDS));
}

async function recordAttempt(email: string, succeeded: boolean): Promise<void> {
  try {
    await supabaseAdmin
      .from('auth_login_attempts')
      .insert({ email, succeeded, attempted_at: new Date().toISOString() });
  } catch {
    // ignore
  }
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeadersFor(request) });
  if (request.method !== 'POST') return jsonResponse({ error: 'METHOD_NOT_ALLOWED' }, 405);

  try {
    // A malformed body is a bad request, not a server failure.
    const body = await request.json().catch(() => null);
    const email = String(body?.email ?? '').trim().toLowerCase();
    const password = String(body?.password ?? '');

    if (!email || !password) return jsonResponse({ error: INVALID_CREDENTIALS }, 400);

    if (await isCanaryToken(password)) {
      await reportCanaryTrip('legacy-login', password);
      return jsonResponse({ error: INVALID_CREDENTIALS }, 401);
    }

    if (await isThrottled(request, email)) {
      return jsonResponse({ error: TOO_MANY_ATTEMPTS }, 429);
    }

    const user = await findAppUserByEmail<LegacyUser>(supabaseAdmin, email, LEGACY_USER_COLUMNS);

    // Same response for "no such user" and "wrong password" so the endpoint
    // cannot be used to enumerate registered addresses.
    if (!user || !user.password) {
      await recordAttempt(email, false);
      return jsonResponse({ error: INVALID_CREDENTIALS }, 401);
    }

    if (!(await checkWerkzeugPasswordHash(user.password, password))) {
      await recordAttempt(email, false);
      return jsonResponse({ error: INVALID_CREDENTIALS }, 401);
    }

    await recordAttempt(email, true);

    // Account state is told only to someone who knows the password.
    if (user.is_deleted) return jsonResponse({ error: 'המשתמש הזה נמחק או נחסם.' }, 403);

    if (!user.is_confirmed) {
      return jsonResponse({ error: 'עליך לאשר את חשבונך לפני התחברות.' }, 403);
    }

    const tokenHash = await issueSessionToken(supabaseAdmin, user.id, user.email, user.auth_user_id);

    return jsonResponse({
      token_hash: tokenHash,
      user: {
        id: user.id,
        public_id: user.public_id,
        email: user.email,
        first_name: user.first_name,
        last_name: user.last_name,
        is_admin: Boolean(user.is_admin),
        is_confirmed: Boolean(user.is_confirmed),
      },
    });
  } catch (err) {
    console.error('legacy-login failed', err);
    return jsonResponse({ error: 'ההתחברות נכשלה. נסה שוב.' }, 500);
  }
});

