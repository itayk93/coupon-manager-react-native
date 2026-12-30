// @ts-ignore Explicit extension required by the Edge runtime.
import { extractClientIp, ipLimitKey } from './clientIp.ts';

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Counts one call against `key` and says whether it is still allowed.
 *
 * Counting happens before the work, so a request that fails or finds nothing
 * still costs its share. An unreachable limiter throws: everything it guards
 * needs the same database anyway, and "no limit" is the state an attacker
 * would want.
 */
export async function takeLimit(db: any, key: string, max: number, windowSeconds: number): Promise<boolean> {
  const { data, error } = await db.rpc('take_request_limit', {
    p_key_hash: await sha256(key), p_max: max, p_window_seconds: windowSeconds,
  });
  if (error) throw new Error('LIMITER_UNAVAILABLE');
  return data === true;
}

/**
 * Same, per caller network: an IPv6 subscriber is limited by its /64, because
 * one address is not something it has to keep.
 */
export function takeIpLimit(db: any, req: Request, scope: string, max: number, windowSeconds: number) {
  return takeLimit(db, `${scope}:ip:${ipLimitKey(extractClientIp(req))}`, max, windowSeconds);
}
