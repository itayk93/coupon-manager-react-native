// Mints a real Supabase session for a legacy user row.
//
// One caller left, legacy-login: the Werkzeug accounts are the only ones that
// still need a session minted by hand. Google used to be the other, through a
// google-auth function the app stopped calling once signInWithOAuth covered
// both platforms; that function is gone.
//
// A caller that hands back a user without a session leaves them invisible to
// RLS and locked out of their own data, so the token is not optional.
//
// Identity: the application row is the one the caller resolved (by id, never by
// address), and the Auth row must be the one it is linked to. Auth mints a
// magic link by address, so the row that comes back is checked against the link
// before its token reaches anyone.

import { createClient, SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { assertSessionBelongsTo, normalizeEmail, sameEmail } from './authIdentity.ts';
import { ensureAuthUser, unusablePassword } from './authUsers.ts';

/**
 * Ensures an auth.users row exists for this legacy user, links it back to
 * public.users.auth_user_id, and returns a one-time token the client exchanges
 * for a session via verifyOtp.
 *
 * The auth password is a server-generated random value nobody ever sees. The
 * caller is responsible for having authenticated the user already — by the
 * Werkzeug hash, or by a verified Google token.
 */
export async function issueSessionToken(
  supabaseAdmin: SupabaseClient,
  userId: number,
  email: string,
  authUserId: string | null,
): Promise<string> {
  const address = normalizeEmail(email);
  let authId = authUserId;

  if (authId) {
    const { data, error } = await supabaseAdmin.auth.admin.getUserById(authId);
    if (error) throw error;
    const authUser = data?.user;
    if (!authUser) throw new Error('AUTH_USER_MISSING');
    // The link is the identity. If the address moved on the Auth side, this
    // application row now points at somebody else's login and we refuse rather
    // than mint a session for it.
    if (!sameEmail(authUser.email, address)) {
      throw new Error('AUTH_EMAIL_MISMATCH');
    }
    // A linked row that was never confirmed may still hold a password chosen by
    // whoever registered the address first. It is ours to keep only after that
    // password is replaced, which is also what makes the row usable at all.
    if (!authUser.email_confirmed_at) {
      const { error: confirmError } = await supabaseAdmin.auth.admin.updateUserById(authId, {
        password: unusablePassword(),
        email_confirm: true,
      });
      if (confirmError) throw confirmError;
    }
  } else {
    authId = await ensureAuthUser(supabaseAdmin, { id: userId, email: address });
  }

  const { error: linkError } = await supabaseAdmin
    .from('users')
    .update({ auth_user_id: authId })
    .eq('id', userId);
  if (linkError) throw linkError;

  const { data: link, error: linkGenError } = await supabaseAdmin.auth.admin.generateLink({
    type: 'magiclink',
    email: address,
  });
  if (linkGenError) throw linkGenError;

  assertSessionBelongsTo(authId, link?.user?.id);

  return link.properties.hashed_token;
}

export function adminClient(): SupabaseClient {
  return createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { persistSession: false } },
  );
}
