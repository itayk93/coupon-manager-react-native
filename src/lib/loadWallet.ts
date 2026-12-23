import { isOffline } from "@/lib/connection";
import { loadOfflineCoupons, offlineEpoch, saveOfflineCoupons } from "@/lib/offlineCoupons";
import type { DecryptedCoupon } from "@/types/coupon";

/** How long to wait for the server before opening the copy on the phone. */
const SLOW_AFTER_MS = 4000;

/**
 * The wallet from the server, or the copy on the phone when there is no
 * connection, when the request fails, or when it is taking too long.
 *
 * In the slow case the request goes on, and `onLate` receives its answer.
 */
export async function loadWallet(
  userId: number,
  fetchWallet: () => Promise<DecryptedCoupon[]>,
  onLate: (coupons: DecryptedCoupon[]) => boolean,
): Promise<DecryptedCoupon[]> {
  if (await isOffline()) {
    const saved = await loadOfflineCoupons(userId);
    if (saved) return saved;
  }

  const epoch = offlineEpoch();
  const save = (coupons: DecryptedCoupon[]) => {
    if (offlineEpoch() === epoch) void saveOfflineCoupons(userId, coupons);
  };
  const live = fetchWallet();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const slow = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), SLOW_AFTER_MS); });
  try {
    const answer = await Promise.race([live, slow]);
    if (answer) {
      save(answer);
      return answer;
    }
    const saved = await loadOfflineCoupons(userId);
    if (!saved) {
      const late = await live;
      save(late);
      return late;
    }
    void live.then((late) => {
      if (offlineEpoch() === epoch && onLate(late)) save(late);
    }).catch(() => {});
    return saved;
  } catch (error) {
    const saved = await loadOfflineCoupons(userId);
    if (saved) return saved;
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
