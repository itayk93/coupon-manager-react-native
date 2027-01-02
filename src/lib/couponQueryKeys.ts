/**
 * React Query keys for a single coupon's detail.
 *
 * The detail carries the decrypted code, and the React Query cache outlives a sign-out: the
 * auth context clears the offline copy, the pending queue and the wallet snapshot, but nothing
 * clears the query cache. A key that named only the route identifier therefore let a second
 * account on the same device read the first account's coupon for as long as the entry lived.
 *
 * The account is part of the key. The identifier stays at index 1, because
 * invalidateCouponDetail() matches on that position.
 */
export function couponDetailKey(identifier: string, userId: number | undefined): readonly unknown[] {
  return ["coupon", identifier, userId ?? "anonymous"];
}
