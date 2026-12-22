import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { assertPublicWebUrl, isPushEndpoint } from '../../supabase/functions/_shared/publicUrl';
import { publicError } from '../../supabase/functions/_shared/publicError';
import { takeLimit } from '../../supabase/functions/_shared/requestLimit';
import { rememberPendingPassword, takePendingPassword } from './pendingPassword';

describe('URLs the server is asked to fetch', () => {
  it.each([
    'http://127.0.0.1/', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/', 'http://[::ffff:169.254.169.254]/',
    'http://[::]/', 'http://100.64.0.1/', 'http://2130706433/', 'http://0x7f.1/', 'http://localhost/',
    'http://localhost./', 'http://db.internal/', 'http://db.internal./', 'http://kong/', 'http://8.8.8.8/',
    'ftp://example.com/', 'http://a:b@example.com/', 'http://example.com:8080/', 'not a url',
  ])('refuses %s', (url) => expect(() => assertPublicWebUrl(url)).toThrow());

  it.each(['https://www.buyme.co.il/x?y=1', 'https://multipass.co.il/', 'http://1.example.com/', 'https://קופון.co.il/'])(
    'accepts %s', (url) => expect(assertPublicWebUrl(url).protocol).toMatch(/^https?:$/));
});

describe('push endpoints', () => {
  it.each([
    'https://fcm.googleapis.com/fcm/send/abc', 'https://web.push.apple.com/abc',
    'https://updates.push.services.mozilla.com/wpush/v2/abc', 'https://wns2-par02p.notify.windows.com/w/?token=abc',
  ])('accepts %s', (url) => expect(isPushEndpoint(url)).toBe(true));

  it.each([
    'https://example.com/x', 'http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.evil.com/x',
    'https://evilnotify.windows.com/x', 'https://fcm.googleapis.com:8443/x', 'https://a@fcm.googleapis.com/x', '', null, {},
  ])('refuses %s', (url) => expect(isPushEndpoint(url)).toBe(false));
});

describe('errors shown to callers', () => {
  it('passes our codes and hides everything else', () => {
    expect(publicError(new Error('NOT_FOUND'))).toBe('NOT_FOUND');
    expect(publicError({ message: 'COUPON_NOT_FOUND' })).toBe('COUPON_NOT_FOUND');
    expect(publicError(new Error('relation "users" does not exist'))).toBe('INTERNAL_ERROR');
    expect(publicError('boom')).toBe('INTERNAL_ERROR');
  });
});

describe('request limiter', () => {
  it('sends a digest, never the address itself', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: true, error: null });
    expect(await takeLimit({ rpc }, 'code:to:a@example.com', 6, 3600)).toBe(true);
    expect(rpc.mock.calls[0][1].p_key_hash).toMatch(/^[0-9a-f]{64}$/);
  });
  it('does not turn into "no limit" when the database refuses', async () => {
    await expect(takeLimit({ rpc: async () => ({ data: null, error: {} }) }, 'k', 1, 1)).rejects.toThrow('LIMITER_UNAVAILABLE');
  });
});

describe('sign-up password', () => {
  it('is handed over once, and only for the same address', () => {
    rememberPendingPassword(' A@Example.com ', 'secret-1');
    expect(takePendingPassword('a@example.com')).toBe('secret-1');
    expect(takePendingPassword('a@example.com')).toBeNull();
    rememberPendingPassword('a@example.com', 'secret-1');
    expect(takePendingPassword('b@example.com')).toBeNull();
  });
  it('is not part of the sign-up request', () => {
    const screen = readFileSync('src/screens/auth/RegisterScreen.tsx', 'utf8');
    const body = screen.slice(screen.indexOf('mode: "signup"'), screen.indexOf('newsletterSubscription: newsletterOptIn'));
    expect(body).not.toContain('password');
  });
});

describe('hosted newsletters', () => {
  it('run in an origin of their own', async () => {
    const { default: handler } = await import('../../api/n.js');
    vi.stubGlobal('fetch', async () => new Response('<script>1</script>'));
    const headers: Record<string, string> = {};
    const res = { setHeader: (k: string, v: string) => { headers[k] = v; }, status: () => res, send: () => res };
    await handler({ query: { id: '1' } }, res);
    vi.unstubAllGlobals();
    expect(headers['Content-Security-Policy']).toMatch(/^sandbox /);
    expect(headers['Content-Security-Policy']).not.toContain('allow-same-origin');
  });
});
