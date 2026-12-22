// Screens URLs the server is asked to call. Import-free on purpose, so the
// vitest suite runs the real code.

/** Carries text that is safe to show to the user. */
export class WebPageError extends Error {}

/**
 * The host as the network stack will see it. Every IP literal is refused, not
 * only private ones: `new URL` rewrites `::ffff:127.0.0.1` to `::ffff:7f00:1`
 * and `2130706433` to `127.0.0.1`, so matching private ranges by text always
 * leaves a spelling uncovered, and no coupon page lives on a bare IP.
 *
 * Known limit: a domain that resolves to a private address still passes. The
 * edge runtime has no DNS lookup to check it with.
 */
export function publicHostname(url: URL): string | null {
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (host.includes(':') || /^[\d.]+$/.test(host) || !host.includes('.')) return null;
  if (/\.(localhost|local|internal|lan|home\.arpa)$/.test(host)) return null;
  return host;
}

export function assertPublicWebUrl(rawUrl: string): URL {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new WebPageError('כתובת האתר אינה תקינה');
  }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
    throw new WebPageError('כתובת האתר אינה תקינה');
  }
  if (url.port && url.port !== '80' && url.port !== '443') {
    throw new WebPageError('כתובת האתר משתמשת ביציאה לא נתמכת');
  }
  if (!publicHostname(url)) throw new WebPageError('כתובת האתר אינה ציבורית');
  return url;
}

const PUSH_HOSTS = ['fcm.googleapis.com', 'web.push.apple.com'];
const PUSH_HOST_SUFFIXES = ['.push.apple.com', '.push.services.mozilla.com', '.notify.windows.com'];

/** Web Push endpoints are issued by the browser vendor; nothing else is one. */
export function isPushEndpoint(raw: unknown): raw is string {
  if (typeof raw !== 'string' || raw.length > 2048) return false;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  return PUSH_HOSTS.includes(host) || PUSH_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
}
