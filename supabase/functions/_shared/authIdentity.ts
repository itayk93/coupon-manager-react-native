// Identity rules for the two places where a session and an application row meet.
//
// Both directions used to match on email alone. An address is not an identity:
// it can change on either side, and two rows that share one string are not
// therefore one person. Everything here keys on the Auth user id and treats an
// email match as a hint that still has to be checked against the link.

export type AuthUserLike = {
  id: string;
  email?: string | null;
  email_confirmed_at?: string | null;
};

export type AppUserLike = {
  id: number;
  email: string;
  auth_user_id?: string | null;
};

/** Raised when two rows that are supposed to describe one person do not. */
export class IdentityMismatch extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'IdentityMismatch';
  }
}

export function normalizeEmail(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

export function sameEmail(left: unknown, right: unknown): boolean {
  const normalized = normalizeEmail(left);
  return normalized !== '' && normalized === normalizeEmail(right);
}

/**
 * `_` and `%` are wildcards to LIKE. An address with an underscore in it (most
 * of them) matched other people's rows, which is how one person's name ended up
 * on another person's mail.
 */
export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

/**
 * The session we just minted has to belong to the Auth user we resolved. Auth
 * mints by address, so a row whose email has moved on hands back a login that
 * belongs to somebody else.
 */
export function assertSessionBelongsTo(
  expectedAuthUserId: string | null | undefined,
  mintedUserId: string | null | undefined,
): void {
  if (!expectedAuthUserId || mintedUserId !== expectedAuthUserId) {
    throw new IdentityMismatch(
      `minted session belongs to ${mintedUserId ?? 'nobody'}, expected ${expectedAuthUserId ?? 'nobody'}`,
    );
  }
}

/**
 * An Auth row may be attached to an application row only while no other
 * application row already owns it. Two rows claiming one login is exactly the
 * split identity this file exists to prevent.
 */
export function assertAuthRowUnclaimed(
  authUserId: string,
  ownerAppUserId: number | null | undefined,
  appUserId: number,
): void {
  if (ownerAppUserId !== null && ownerAppUserId !== undefined && ownerAppUserId !== appUserId) {
    throw new IdentityMismatch(`auth user ${authUserId} already belongs to app user ${ownerAppUserId}`);
  }
}
