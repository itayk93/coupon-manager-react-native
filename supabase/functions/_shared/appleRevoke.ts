/**
 * Disconnects "Sign in with Apple" when an account is deleted, as Apple asks.
 *
 * The refresh token comes from the person's own device with the deletion request
 * and is never stored here. Needs two secrets from an Apple Developer key with
 * Sign in with Apple enabled: APPLE_KEY_ID and APPLE_PRIVATE_KEY (the .p8 text).
 */
const env = (name: string): string => (globalThis as any).Deno?.env.get(name)?.trim() ?? '';

const base64Url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const encodeJson = (value: unknown): string => base64Url(new TextEncoder().encode(JSON.stringify(value)));

/** The short-lived ES256 token Apple accepts as a client secret. */
export async function appleClientSecret(
  config: { teamId: string; clientId: string; keyId: string; privateKey: string },
  now = Math.floor(Date.now() / 1000),
): Promise<string> {
  const der = atob(config.privateKey.replace(/\\n/g, '\n').replace(/-----[^-]+-----/g, '').replace(/\s+/g, ''));
  const key = await crypto.subtle.importKey(
    'pkcs8', Uint8Array.from(der, (char) => char.charCodeAt(0)),
    { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'],
  );
  const unsigned = `${encodeJson({ alg: 'ES256', kid: config.keyId })}.${encodeJson({
    iss: config.teamId, iat: now, exp: now + 300, aud: 'https://appleid.apple.com', sub: config.clientId,
  })}`;
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(unsigned));
  return `${unsigned}.${base64Url(new Uint8Array(signature))}`;
}

// Fixed addresses, so they do not depend on the outbound allowlist.
const askApple = (path: 'revoke' | 'token', form: Record<string, string>): Promise<Response> =>
  fetch(`https://appleid.apple.com/auth/${path}`, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form).toString(),
  });

/**
 * True only when Apple says the token no longer works. Its revoke address
 * answers 200 even to a request signed with the wrong key, so that answer
 * alone proves nothing. Never throws: the account is already gone.
 */
export async function revokeAppleToken(refreshToken: unknown): Promise<boolean> {
  if (typeof refreshToken !== 'string' || !refreshToken || refreshToken.length > 2000) return false;
  const keyId = env('APPLE_KEY_ID');
  const privateKey = env('APPLE_PRIVATE_KEY');
  if (!keyId || !privateKey) {
    console.warn('[apple-revoke] APPLE_KEY_ID or APPLE_PRIVATE_KEY is not set');
    return false;
  }
  try {
    // The Services ID the sign-in itself uses; Apple ties the token to it.
    const clientId = env('APPLE_CLIENT_ID') || 'com.itaykarkason.couponmaster.login';
    const client = {
      client_id: clientId,
      client_secret: await appleClientSecret({ teamId: env('APPLE_TEAM_ID') || 'TM252YSY6T', clientId, keyId, privateKey }),
    };
    const revoked = await askApple('revoke', { ...client, token: refreshToken, token_type_hint: 'refresh_token' });
    await revoked.body?.cancel();
    if (!revoked.ok) {
      console.error('[apple-revoke] status:', revoked.status);
      return false;
    }
    const check = await askApple('token', { ...client, grant_type: 'refresh_token', refresh_token: refreshToken });
    const answer = await check.json().catch(() => null);
    if (answer?.error === 'invalid_grant') return true;
    console.error('[apple-revoke] token still accepted or key refused:', check.status);
    return false;
  } catch (error) {
    console.error('[apple-revoke] failed:', error instanceof Error ? error.name : 'unknown');
    return false;
  }
}
