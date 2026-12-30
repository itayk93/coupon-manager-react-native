// One way to find the application row for an address.
//
// The paths that resolve an address had drifted apart: some matched exactly,
// send-password-reset fell back to LIKE (where `_` and `%` are wildcards) and
// send-verification-code matched on an unescaped pattern, so an address with an
// underscore in it could pick up somebody else's row and put their first name
// on the mail. Every one of them also used maybeSingle(), which throws as soon
// as two rows match — and this database allows two rows for one address today,
// because nothing enforces lowercase uniqueness. A duplicate therefore turned a
// password reset into a 500 while an unknown address got a calm "sent", which is
// a better account-existence oracle than the timing ever was.
//
// So: exact and normalised first, escaped case-insensitive second, a list
// instead of a single row, and a deterministic pick that never throws.

import { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { escapeLikePattern, normalizeEmail } from './authIdentity.ts';

export type AppUserRowLike = {
  id: number;
  email?: string | null;
  is_deleted?: boolean | null;
};

/**
 * One row out of however many matched.
 *
 * A live row wins over a soft-deleted one (a deleted account must not shadow
 * the account that replaced it), and the lowest id breaks any remaining tie, so
 * the answer does not depend on the order Postgres happened to return.
 */
export function chooseAppUser<T extends AppUserRowLike>(rows: T[]): T | null {
  if (rows.length === 0) return null;
  const live = rows.filter((row) => !row.is_deleted);
  const candidates = live.length > 0 ? live : rows;
  return candidates.reduce((lowest, row) => (row.id < lowest.id ? row : lowest));
}

/**
 * The application row for `email`, or null.
 *
 * `columns` is passed through to PostgREST, so each caller gets the fields it
 * needs and nothing more. Include `is_deleted` where the answer depends on it:
 * without it a soft-deleted duplicate cannot be told apart from a live one.
 */
export async function findAppUserByEmail<T extends AppUserRowLike>(
  db: SupabaseClient,
  email: unknown,
  columns: string,
): Promise<T | null> {
  const address = normalizeEmail(email);
  if (!address) return null;

  const exact = await db.from('users').select(columns).eq('email', address).order('id').limit(2);
  if (exact.error) throw exact.error;
  const exactRow = chooseAppUser((exact.data ?? []) as unknown as T[]);
  if (exactRow) return exactRow;

  // Only reached when no row is stored under the normalised address: covers a
  // row saved with different capitalisation. The pattern is escaped, so the `_`
  // in most addresses is a literal underscore and not "any character".
  const loose = await db
    .from('users')
    .select(columns)
    .ilike('email', escapeLikePattern(address))
    .order('id')
    .limit(2);
  if (loose.error) throw loose.error;
  return chooseAppUser((loose.data ?? []) as unknown as T[]);
}
