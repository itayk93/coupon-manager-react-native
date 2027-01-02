import type { QueryClient } from "@tanstack/react-query";

type AccountId = number | string | null | undefined;

function isSignedIn(id: AccountId): id is number | string {
  return id !== null && id !== undefined;
}

/**
 * The React Query cache belongs to whoever is signed in. Nothing used to drop
 * it at the end of a session: signing out cleared the stored user, the offline
 * wallet, the pending queue and the list snapshot, but every cached query
 * stayed in memory, so a second account on the same device could be served the
 * first account's coupons, codes included, without a server call.
 *
 * Returns true when the cache was cleared, so a caller can tell the two apart
 * in a test and in a log line.
 *
 * Clearing only on a real transition matters: a first launch has no previous
 * account, and wiping the cache there would throw away whatever the app has
 * just legitimately loaded.
 */
export function resetQueryCacheForAccountChange(
  client: Pick<QueryClient, "clear">,
  previousAccountId: AccountId,
  nextAccountId: AccountId,
): boolean {
  const wasSignedIn = isSignedIn(previousAccountId);
  const isNowSignedIn = isSignedIn(nextAccountId);
  const changed = !isNowSignedIn || !wasSignedIn || previousAccountId !== nextAccountId;

  // Sign-out with no previous account (a session that never resolved) has
  // nothing of anyone's to drop.
  if (!wasSignedIn || !changed) return false;

  client.clear();
  return true;
}
