import type { DecryptedCoupon } from "@/types/coupon";

/**
 * The company spellings the app already knows: the admin `companies` table plus
 * the names on the lists it is handed, and nothing else.
 *
 * It used to read the `["coupons"]` prefix out of the cache, which matches every
 * account that had ever been cached on the device — the wallet, the trash, and
 * any account whose entry was still around. Another person's spelling could then
 * be applied to, and saved on, this person's coupon. The caller passes exactly
 * the signed-in account's lists.
 */
export function knownCompanyNames(
  companies: { name?: string | null }[] | undefined,
  lists: (DecryptedCoupon[] | undefined)[]
): string[] {
  const names = new Set<string>();

  (companies ?? []).forEach((company) => {
    const name = company?.name?.trim();
    if (name) names.add(name);
  });

  lists.forEach((coupons) => {
    (coupons ?? []).forEach((coupon) => {
      const name = coupon?.company?.trim();
      if (name) names.add(name);
    });
  });

  return Array.from(names);
}
