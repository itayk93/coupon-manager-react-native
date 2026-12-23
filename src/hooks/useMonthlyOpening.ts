import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { usePathname } from "expo-router";
import { useAuth } from "@/contexts/AuthContext";
import { useCoupons } from "@/hooks/useCoupons";
import { useProfile } from "@/hooks/useProfile";
import { useMonthlyBreakdown } from "@/hooks/useCouponUsage";
import { useInvalidateMonthlySummaries, useMonthlySummaries } from "@/hooks/useMonthlySummaries";
import { israelYearMonth } from "@/lib/israelTime";
import { monthlyRecap, type MonthlyRecap } from "@/lib/monthlyRecap";
import { pickMonthlyOpeningRecap } from "@/lib/monthlyOpening";
import { pickYearlyOpening, type YearlyRecap } from "@/lib/yearlyRecap";
import {
  getLocalLastSeenMonth,
  getLocalLastSeenYear,
  markMonthlySummarySeen,
  MONTHLY_SUMMARY_DEFINITION_VERSION,
  setLocalLastSeenYear,
  upsertMonthlySummary,
} from "@/lib/monthlySummaries";
import { useOfflineWalletStatus } from "@/hooks/useOfflineWalletStatus";

const DATA_WAIT_TIMEOUT_MS = 3000;

export function useMonthlyOpening(enabled: boolean) {
  const { user } = useAuth();
  const pathname = usePathname();
  const { data: coupons } = useCoupons();
  const { usingCache } = useOfflineWalletStatus();
  const { data: profile } = useProfile();
  const { data: breakdown } = useMonthlyBreakdown(coupons ?? []);
  const { data: summaries } = useMonthlySummaries();
  const invalidateSummaries = useInvalidateMonthlySummaries();

  const [autoRecap, setAutoRecap] = useState<MonthlyRecap | null>(null);
  const [autoYearly, setAutoYearly] = useState<YearlyRecap | null>(null);
  const [timedOut, setTimedOut] = useState(false);
  const checkedRef = useRef<string | null>(null);
  const yearlyCheckedRef = useRef<string | null>(null);

  const isOnHomeRoute = pathname === "/" || pathname === "/index" || pathname === "/(tabs)";

  // 3-second cap: never block the user if network/data is slow on launch.
  useEffect(() => {
    if (!enabled || !user) return;
    setTimedOut(false);
    const timer = setTimeout(() => setTimedOut(true), DATA_WAIT_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [enabled, user]);

  // Freeze completed past months in monthly_summaries when missing or outdated.
  useEffect(() => {
    // A frozen month is permanent, so it is never built from the phone's copy.
    if (!user?.id || !coupons || !breakdown || !summaries || usingCache) return;
    const currentYm = israelYearMonth();
    const byMonth = new Map(summaries.map((s) => [s.month, s]));
    const pastMonths = Object.keys(breakdown).filter((m) => m < currentYm);

    for (const ym of pastMonths) {
      const existing = byMonth.get(ym);
      if (!existing || existing.definition_version < MONTHLY_SUMMARY_DEFINITION_VERSION) {
        const recap = monthlyRecap(coupons, breakdown, new Date(), ym);
        void upsertMonthlySummary(user.id, recap).then(() => invalidateSummaries());
      }
    }
  }, [user?.id, coupons, breakdown, summaries, invalidateSummaries, usingCache]);

  const evaluate = useCallback(async () => {
    if (!enabled || !user || !coupons || !breakdown || timedOut) return;
    const currentYm = israelYearMonth();

    // Wrapped timing: the yearly story opens once, on the first January visit.
    if (yearlyCheckedRef.current !== currentYm) {
      const lastSeenYear = await getLocalLastSeenYear();
      const yearlyPick = pickYearlyOpening({
        lastSeenYear,
        coupons,
        breakdown,
        isOnHomeRoute,
      });
      if (yearlyPick) {
        yearlyCheckedRef.current = currentYm;
        setAutoYearly(yearlyPick);
        return; // yearly takes the stage first; the monthly recap waits for the next visit
      }
    }

    if (checkedRef.current === currentYm) return;
    const lastSeenMonth = await getLocalLastSeenMonth();
    const pick = pickMonthlyOpeningRecap({
      lastSeenMonth,
      serverSummaries: summaries,
      coupons,
      breakdown,
      memberSince: profile?.created_at ?? null,
      isOnHomeRoute,
    });
    if (pick) {
      checkedRef.current = currentYm;
      setAutoRecap(pick);
    }
  }, [enabled, user, coupons, breakdown, timedOut, summaries, profile?.created_at, isOnHomeRoute]);

  useEffect(() => {
    void evaluate();
  }, [evaluate]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void evaluate();
    });
    return () => sub.remove();
  }, [evaluate]);

  const dismissAuto = useCallback(
    (recap: MonthlyRecap) => {
      setAutoRecap(null);
      void markMonthlySummarySeen(user?.id, recap).then(() => invalidateSummaries());
    },
    [user?.id, invalidateSummaries]
  );

  const dismissYearly = useCallback((recap: YearlyRecap) => {
    setAutoYearly(null);
    void setLocalLastSeenYear(recap.year);
  }, []);

  return { autoRecap, dismissAuto, autoYearly, dismissYearly };
}
