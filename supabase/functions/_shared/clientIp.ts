/**
 * Single source of truth for the caller's IP. Kept import-free so the RN-side
 * vitest suite (src/lib/extractClientIp.test.ts) can exercise it directly.
 */
export function extractClientIp(req: Request): string {
  // The hosted platform sits behind Cloudflare, which overwrites
  // cf-connecting-ip with the real client IP. This is only as trustworthy as
  // the ingress path: if an origin were reachable without Cloudflare in
  // front, this header would also be client-controlled. The admin IP
  // allowlist therefore stays an advisory layer on top of the JWT check,
  // never proof of origin.
  const cfIp = req.headers.get('cf-connecting-ip')?.trim();
  if (cfIp) return cfIp;
  // Fallback (self-host / local): proxies APPEND to x-forwarded-for, so the
  // right-most entry is the one the nearest proxy vouches for; the left-most
  // is whatever the client claimed. Best-effort only.
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    const entries = forwarded.split(',').map((entry) => entry.trim()).filter(Boolean);
    const last = entries[entries.length - 1];
    if (last) return last;
  }
  const realIp = req.headers.get('x-real-ip');
  if (realIp) return realIp.trim();
  return 'unknown';
}

/** A dotted-quad IPv4 address as four bytes, or null. */
function parseIpv4(value: string): number[] | null {
  const parts = value.split('.');
  if (parts.length !== 4) return null;
  const bytes: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const byte = Number(part);
    if (byte > 255) return null;
    bytes.push(byte);
  }
  return bytes;
}

/** An IPv6 address as its eight hextets, or null. Accepts `::`, an embedded IPv4 tail and leading zeros. */
function parseIpv6(value: string): number[] | null {
  if (!value.includes(':')) return null;
  const halves = value.split('::');
  if (halves.length > 2) return null;

  const groupsToHextets = (groups: string[]): number[] | null => {
    const hextets: number[] = [];
    for (let index = 0; index < groups.length; index += 1) {
      const group = groups[index]!;
      const embedded = parseIpv4(group);
      if (embedded) {
        // `::ffff:203.0.113.9` and friends: the last 32 bits written as IPv4.
        if (index !== groups.length - 1) return null;
        hextets.push((embedded[0]! << 8) | embedded[1]!, (embedded[2]! << 8) | embedded[3]!);
        continue;
      }
      if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
      hextets.push(parseInt(group, 16));
    }
    return hextets;
  };

  const head = groupsToHextets(halves[0] === '' ? [] : halves[0]!.split(':'));
  const tail = groupsToHextets(halves.length === 2 && halves[1] !== '' ? halves[1]!.split(':') : []);
  if (!head || !tail) return null;

  if (halves.length === 2) {
    const missing = 8 - head.length - tail.length;
    if (missing < 1) return null;
    return [...head, ...new Array<number>(missing).fill(0), ...tail];
  }
  return head.length === 8 ? head : null;
}

/**
 * The address a rate limiter may count one caller under.
 *
 * A subscriber on IPv6 usually gets a whole /64 — more addresses than can be
 * tried in any window — so a limit keyed on the address itself never fires: the
 * caller takes a new address per request and starts again at zero. Grouping at
 * /64 makes the limit bite for the network the ISP actually handed out. IPv4
 * addresses arrive one at a time, so they stay whole.
 *
 * This is only for limiter keys. What gets stored and what the admin allowlist
 * reads stays the raw address from extractClientIp: user_consents.ip_address
 * and the activity log keep the address the caller actually used, and an
 * existing allowlist entry is not rewritten under anyone's feet.
 *
 * Anything that does not parse is returned unchanged, so an unreadable value
 * gets its own bucket instead of being merged with strangers'.
 */
export function ipLimitKey(ip: string): string {
  const value = String(ip ?? '').trim().toLowerCase().replace(/^\[/, '').replace(/\]$/, '');
  if (value === '' || value === 'unknown') return 'unknown';

  // `fe80::1%eth0` — the zone id names a local interface, not the network.
  const address = value.split('%')[0] || value;

  const v4 = parseIpv4(address);
  if (v4) return v4.join('.');

  const v6 = parseIpv6(address);
  if (!v6) return address;

  // An IPv4 client that reached us over a dual-stack socket. Its /64 is the
  // whole ::ffff:0:0/96 range, which would put every IPv4 caller in one bucket.
  if (v6.slice(0, 5).every((hextet) => hextet === 0) && v6[5] === 0xffff) {
    return [v6[6]! >> 8, v6[6]! & 0xff, v6[7]! >> 8, v6[7]! & 0xff].join('.');
  }

  return `${v6.slice(0, 4).map((hextet) => hextet.toString(16)).join(':')}::/64`;
}
