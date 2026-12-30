// Finding and creating the auth.users row that belongs to an application row.
//
// Two callers need this: legacy-login, which mints a session after checking the
// legacy password, and send-password-reset, which needs a row to mint a
// recovery link for. Both used to assume the row was already there; the reset
// path answered "sent" to an account that could never receive a mail because
// Auth had never heard of the address.

import { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { assertAuthRowUnclaimed, normalizeEmail, sameEmail } from './authIdentity.ts';

const AUTH_PAGE_SIZE = 1000;
const AUTH_MAX_PAGES = 20;

export type AppUserRow = {
  id: number;
  email: string;
  auth_user_id?: string | null;
};

/** Nobody ever sees this; it only replaces a password chosen before the account was verified. */
export function unusablePassword(): string {
  return crypto.randomUUID() + crypto.randomUUID();
}

/**
 * Finds the Auth row for an address.
 *
 * The admin list API has no filter, and the old code stopped at the first page
 * of 1,000 users — past that an account was simply not found. The SQL helper
 * does the lookup; the paged scan stays as the fallback for a project where the
 * migration has not run yet.
 */
export async function findAuthUserByEmail(supabaseAdmin: SupabaseClient, email: string) {
  const { data, error } = await supabaseAdmin.rpc('auth_user_id_by_email', {
    p_email: normalizeEmail(email),
  });
  if (!error && typeof data === 'string' && data) {
    const { data: found } = await supabaseAdmin.auth.admin.getUserById(data);
    if (found?.user) return found.user;
  }

  for (let page = 1; page <= AUTH_MAX_PAGES; page += 1) {
    const { data, error: listError } = await supabaseAdmin.auth.admin.listUsers({
      page,
      perPage: AUTH_PAGE_SIZE,
    });
    if (listError) throw listError;
    const users = data?.users ?? [];
    const match = users.find((candidate) => sameEmail(candidate.email, email));
    if (match) return match;
    if (users.length < AUTH_PAGE_SIZE) break;
  }
  return null;
}

/** Which application row, if any, already owns this Auth user. */
export async function appUserLinkedTo(
  supabaseAdmin: SupabaseClient,
  authUserId: string,
): Promise<number | null> {
  const { data } = await supabaseAdmin
    .from('users')
    .select('id')
    .eq('auth_user_id', authUserId)
    .maybeSingle();
  return data?.id ?? null;
}

/**
 * The Auth user id for an application row, created and made safe to use.
 *
 * A row that already exists for the address is adopted only when no other
 * application row owns it, and its password is replaced before we hand it back:
 * whoever registered that address first chose that password, and an account
 * that has proved itself another way must not hand them a working login. The
 * row is confirmed for the same reason — an unconfirmed row cannot sign in, and
 * it is the state a stranger's abandoned sign-up leaves behind.
 */
export async function ensureAuthUser(
  supabaseAdmin: SupabaseClient,
  appUser: AppUserRow,
): Promise<string> {
  const address = normalizeEmail(appUser.email);
  if (!address) throw new Error('APP_USER_WITHOUT_EMAIL');

  const { data: created, error: createError } = await supabaseAdmin.auth.admin.createUser({
    email: address,
    email_confirm: true,
    password: unusablePassword(),
    user_metadata: { legacy_user_id: appUser.id },
  });
  if (!createError) return created.user.id;

  // A concurrent login, or the other entry point, may have created it.
  const existing = await findAuthUserByEmail(supabaseAdmin, address);
  if (!existing) throw createError;
  assertAuthRowUnclaimed(existing.id, await appUserLinkedTo(supabaseAdmin, existing.id), appUser.id);

  const { error: rotateError } = await supabaseAdmin.auth.admin.updateUserById(existing.id, {
    password: unusablePassword(),
    email_confirm: true,
  });
  if (rotateError) throw rotateError;

  return existing.id;
}
