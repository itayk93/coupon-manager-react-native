import { onWidgetNotificationRefresh, registerWidgetNotificationTask } from "@/lib/widgetNotificationTask";
import { useEffect, useMemo } from "react";
import { AppState } from "react-native";
import * as Notifications from "expo-notifications";
import { createWidgetWalletRefresh } from "@/lib/widgetWalletRefresh";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { useCoupons } from "@/hooks/useCoupons";
import { useCompanies } from "@/hooks/useCompanies";
import { useProfile } from "@/hooks/useProfile";
import { useSavingsByMonth } from "@/hooks/useCouponUsage";
import { startWidgetBackgroundRefresh, stopWidgetBackgroundRefresh, widgetWriteGuard } from "@/lib/widgetBackgroundTask";
import { syncWidget } from "@/lib/widgetSync";
import { clearWidgetData, isWidgetSupported } from "../../modules/coupon-widget";

const FOREGROUND_REFRESH_INTERVAL_MS = 3 * 60 * 1000;

/**
 * Mirrors the coupon list into the home-screen widget's shared storage.
 * Mount once, near the root.
 */
export function useWidgetSync() {
  const { user, isLoading } = useAuth();
  const queryClient = useQueryClient();
  const { data: coupons } = useCoupons();
  const { data: companies } = useCompanies();
  // Only used to recognise a signup anniversary; a missing profile just means
  // that one scene never fires.
  const { data: profile } = useProfile();
  const { data: savingsMonths } = useSavingsByMonth(coupons);

  // company name -> companies.image_path, for logo resolution in the widget.
  const imagePathByCompany = useMemo(() => {
    const map: Record<string, string | null> = {};
    for (const company of companies ?? []) map[company.name] = company.image_path ?? null;
    return map;
  }, [companies]);

  useEffect(() => {
    if (!isWidgetSupported) return;

    if (isLoading) return;

    if (!user) {
      // Don't leave coupon codes on the home screen after sign-out. The widget
      // itself is for every account — `users.allow_widget_access` is a legacy
      // column from the old product and deliberately not consulted here.
      void stopWidgetBackgroundRefresh().catch(() => {});
      clearWidgetData();
      return;
    }

    let active = true;
    void startWidgetBackgroundRefresh().then(() => registerWidgetNotificationTask()).catch(() => {});
    const mayWrite = widgetWriteGuard();
    if (coupons) void syncWidget(coupons, imagePathByCompany, profile?.created_at ?? null, () => active && mayWrite(), savingsMonths);
    return () => { active = false; };
  }, [isLoading, user, coupons, imagePathByCompany, profile?.created_at, savingsMonths]);

  // A server push can arrive after a web/provider mutation while the native
  // wallet is still fresh in React Query. Alert delivery alone never updated
  // shared widget storage. Refetch on receipt/tap and on foreground, then the
  // data effect above rebuilds the widget from the same ledger-backed wallet.
  // The OS still controls background task delivery and widget redraw timing.
  useEffect(() => {
    if (!isWidgetSupported || !user) return;
    const wallet = createWidgetWalletRefresh(queryClient, user.id);
    const refresh = () => { void wallet.refresh().catch(() => {}); };
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    const startPolling = () => {
      if (pollTimer !== null) return;
      pollTimer = setInterval(refresh, FOREGROUND_REFRESH_INTERVAL_MS);
    };
    const stopPolling = () => {
      if (pollTimer === null) return;
      clearInterval(pollTimer);
      pollTimer = null;
    };
    if (AppState.currentState === "active") startPolling();
    const foreground = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        refresh();
        startPolling();
      } else {
        stopPolling();
      }
    });
    const received = Notifications.addNotificationReceivedListener(refresh);
    const tapped = Notifications.addNotificationResponseReceivedListener(refresh);
    const silentPush = onWidgetNotificationRefresh(refresh);
    // A tap that cold-started the app may predate these listeners.
    if (Notifications.getLastNotificationResponse()) refresh();
    return () => {
      stopPolling();
      wallet.stop();
      foreground.remove();
      received.remove();
      tapped.remove();
      silentPush();
    };
  }, [queryClient, user]);
}
