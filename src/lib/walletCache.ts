/**
 * Merging one coupon the vault returned into the cached wallet list, so a
 * single add or edit does not refetch and re-decrypt every coupon.
 *
 * Kept free of React Query so the rules can be tested on their own.
 */
export type WalletCoupon = {
  id: number;
  status?: string | null;
  deleted_at?: string | null;
  is_shared_with_me?: boolean;
};

/** The vault's list leaves out sold and trashed coupons; the cache must too. */
export function belongsInWallet(coupon: WalletCoupon): boolean {
  return coupon.status !== "נמכר" && !coupon.deleted_at;
}

/**
 * The wallet with `coupon` in place of its old copy, at the top when new, or
 * gone when it no longer belongs there. The cached "shared with me" flag wins,
 * since the vault's create and update answers do not carry it.
 */
export function mergeCouponIntoWallet<T extends WalletCoupon>(current: T[], coupon: T): T[] {
  const exists = current.some((c) => c.id === coupon.id);
  if (!belongsInWallet(coupon)) return exists ? current.filter((c) => c.id !== coupon.id) : current;
  if (!exists) return [coupon, ...current];
  return current.map((c) =>
    c.id === coupon.id ? { ...coupon, is_shared_with_me: c.is_shared_with_me ?? coupon.is_shared_with_me } : c
  );
}

/**
 * Puts one coupon's cached row back the way it was, leaving every other row
 * alone. An edit made without a connection is kept in the queue, not in the
 * cache: the cache keeps what the server has, and `projectWallet` lays the
 * waiting edit on top when a screen reads it. Writing the queued edit into the
 * cache instead left a refused edit on screen as if it had been saved.
 */
export function restoreCouponRow<T extends { id: number }>(
  current: T[],
  id: number,
  previous: T
): T[] {
  return current.map((coupon) => (coupon.id === id ? previous : coupon));
}
