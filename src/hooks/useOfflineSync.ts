import { useEffect } from "react";
import { AppState } from "react-native";
import NetInfo from "@react-native-community/netinfo";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { recordSentOp } from "@/hooks/useCoupons";
import { getOfflineWalletStatus } from "@/lib/offlineCoupons";
import { getPendingOps, openPendingOps } from "@/lib/pendingOps";
import { onSyncRequested, syncPendingOps } from "@/lib/pendingSync";
import { notifyEvent } from "@/lib/notifyEvent";

/** While something is waiting and the phone says it is connected, try again. */
const RETRY_MS = 60_000;

/**
 * Sends what was done without a connection as soon as there is one, then brings
 * the wallet up to date. Mount once, near the root.
 */
export function useOfflineSync() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const userId = user?.id;
  const email = user?.email;

  useEffect(() => {
    if (userId === undefined || !email) {
      void openPendingOps(null);
      return;
    }
    let active = true;

    const sync = async () => {
      try {
        const changed = await syncPendingOps(userId, email, (op, result) => {
          recordSentOp(queryClient, userId, op, result);
          if (op.kind === "usage" && result.usage) {
            notifyEvent("usage_recorded", { couponId: op.couponId, importKey: op.key, fullyUsed: result.usage.fullyUsed });
          }
        });
        if (!active || !changed) return;
        await Promise.all(["coupons", "coupon", "coupon_usage", "coupon_usage_stats", "coupon_tags", "coupon_tags_map", "tags"]
          .map((key) => queryClient.invalidateQueries({ queryKey: [key] })));
      } catch (error) {
        console.warn("[offline] sync failed", error);
      }
    };

    const reconnect = async () => {
      await sync();
      // The wallet on screen came from the phone and nothing else would replace it.
      if (active && getOfflineWalletStatus().usingCache) {
        void queryClient.invalidateQueries({ queryKey: ["coupons", userId], exact: true });
      }
    };

    void openPendingOps(userId).then(() => { if (active) void sync(); });
    const stopRequests = onSyncRequested(() => void sync());
    let online: boolean | null = null;
    const network = NetInfo.addEventListener((state) => {
      const now = state.isConnected !== false && state.isInternetReachable !== false;
      if (now && online === false) void reconnect();
      online = now;
    });
    const foreground = AppState.addEventListener("change", (state) => {
      if (state === "active" && getPendingOps().length) void sync();
    });
    const retry = setInterval(() => {
      if (AppState.currentState === "active" && getPendingOps().length) void sync();
    }, RETRY_MS);

    return () => {
      active = false;
      stopRequests();
      network();
      foreground.remove();
      clearInterval(retry);
    };
  }, [queryClient, userId, email]);
}
