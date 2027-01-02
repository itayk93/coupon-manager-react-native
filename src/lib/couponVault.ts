import { supabase } from '@/integrations/supabase/client';
import { isNetworkFailure, NoAnswerError } from '@/lib/connection';

function isUnauthenticated(error: unknown): boolean {
  const status = (error as any)?.context?.status ?? (error as any)?.status;
  // 401 is the only answer that means "this token is stale". The vault answers 403 for a
  // real refusal (a delegated read actor asking for something it may not have), and
  // refreshing a good session to retry a refusal only hides the true error behind a second
  // one.
  return status === 401;
}

/**
 * Calls the vault, and retries once behind a token refresh.
 *
 * An access token that expired while the tab was open makes every vault call
 * fail with 401. Without the retry the wallet renders empty and logged in at
 * the same time, which reads as lost data rather than as a stale session.
 */
export async function couponVault<T>(body: Record<string, unknown>): Promise<T> {
  let { data, error } = await supabase.functions.invoke('coupon-vault', { body });

  if (error && isUnauthenticated(error)) {
    const { data: refreshed, error: refreshError } = await supabase.auth.refreshSession();
    if (!refreshed.session) {
      // Losing signal in the middle of a refresh is not a sign-out. The
      // refresh token is still good and works once the connection is back.
      if (isNetworkFailure(refreshError)) throw new NoAnswerError();
      // The refresh token is gone too, so nothing here can recover: drop the
      // session and let the auth guard send the user to the login screen.
      await supabase.auth.signOut();
      throw new Error('הפעלת ההתחברות פגה. יש להתחבר מחדש.');
    }
    ({ data, error } = await supabase.functions.invoke('coupon-vault', { body }));
  }

  if (error) throw error;
  if (data?.error) throw new Error(data.error);
  return data.data as T;
}
