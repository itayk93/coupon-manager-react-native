import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Modal } from "react-native";
import { useRouter } from "expo-router";
import { RecapStoryPlayer } from "./RecapStoryPlayer";
import { WrappedMonthStory, WrappedYearStory } from "./WrappedStory";
import { KuponiLoading } from "@/components/ui/KuponiLoading";
import { useCoupons } from "@/hooks/useCoupons";
import { useWrappedYear } from "@/hooks/useCouponUsage";
import { wrappedYearScenes } from "@/lib/wrappedRecap";
import { buildMonthlyStory, buildYearlyStory } from "@/lib/recapStory";
import type { MonthlyRecap } from "@/lib/monthlyRecap";
import type { YearlyRecap } from "@/lib/yearlyRecap";

type MonthlyListener = (recap: MonthlyRecap) => void;
const monthlyListeners = new Set<MonthlyListener>();

export function pushMonthlyOpening(recap: MonthlyRecap): void {
  monthlyListeners.forEach((fn) => fn(recap));
}

type YearlyListener = (recap: YearlyRecap) => void;
const yearlyListeners = new Set<YearlyListener>();

export function pushYearlyOpening(recap: YearlyRecap): void {
  yearlyListeners.forEach((fn) => fn(recap));
}

export function MonthlyOpeningModal({
  recap,
  onClose,
}: {
  recap: MonthlyRecap | null;
  onClose: (recap: MonthlyRecap) => void;
}) {
  const router = useRouter();
  const handleClose = useCallback(() => {
    if (recap) onClose(recap);
  }, [onClose, recap]);

  if (!recap) return null;

  return (
    <Modal visible transparent={false} animationType="fade" statusBarTranslucent onRequestClose={handleClose}>
      <WrappedMonthStory
        recap={recap}
        onClose={handleClose}
        onShowAtRisk={
          recap.clean
            ? undefined
            : () => {
                handleClose();
                router.push("/at-risk");
              }
        }
      />
    </Modal>
  );
}

export function YearlyOpeningModal({
  recap,
  onClose,
}: {
  recap: YearlyRecap | null;
  onClose: (recap: YearlyRecap) => void;
}) {
  const router = useRouter();
  const { data: coupons } = useCoupons();
  const wrapped = useWrappedYear(coupons ?? [], recap ? recap.year : null);
  // The old dark story stays as the fallback when the ledger cannot be read
  // or the year has nothing for the new scenes to say.
  const fallbackStory = useMemo(() => (recap ? buildYearlyStory(recap) : null), [recap]);
  const handleClose = useCallback(() => {
    if (recap) onClose(recap);
  }, [onClose, recap]);

  if (!recap || !fallbackStory) return null;

  const wrappedReady = wrapped.data && wrappedYearScenes(wrapped.data).length > 0;
  // No coupons to read (query idle) counts as nothing to tell too: fall back instead of a blank screen.
  const useFallback = wrapped.isError || (!wrapped.data && wrapped.fetchStatus === "idle") || (wrapped.data && !wrappedReady);

  return (
    <Modal visible transparent={false} animationType="fade" statusBarTranslucent onRequestClose={handleClose}>
      {wrappedReady && wrapped.data ? (
        <WrappedYearStory data={wrapped.data} onClose={handleClose} />
      ) : useFallback ? (
        <RecapStoryPlayer
          story={fallbackStory}
          onClose={handleClose}
          onShowHistory={() => {
            handleClose();
            router.push("/monthly-recaps");
          }}
        />
      ) : (
        <KuponiLoading />
      )}
    </Modal>
  );
}

export function MonthlyOpeningHost({
  autoRecap,
  onDismissAuto,
  autoYearly,
  onDismissYearly,
}: {
  autoRecap: MonthlyRecap | null;
  onDismissAuto: (recap: MonthlyRecap) => void;
  autoYearly?: YearlyRecap | null;
  onDismissYearly?: (recap: YearlyRecap) => void;
}) {
  const [manualRecap, setManualRecap] = useState<MonthlyRecap | null>(null);
  const [manualYearly, setManualYearly] = useState<YearlyRecap | null>(null);

  useEffect(() => {
    const monthly: MonthlyListener = (recap) => setManualRecap(recap);
    const yearly: YearlyListener = (recap) => setManualYearly(recap);
    monthlyListeners.add(monthly);
    yearlyListeners.add(yearly);
    return () => {
      monthlyListeners.delete(monthly);
      yearlyListeners.delete(yearly);
    };
  }, []);

  const active = manualRecap ?? autoRecap;
  const activeYearly = manualYearly ?? autoYearly ?? null;

  return (
    <>
      <MonthlyOpeningModal
        recap={active}
        onClose={(recap) => {
          if (manualRecap) {
            setManualRecap(null);
          } else {
            onDismissAuto(recap);
          }
        }}
      />
      <YearlyOpeningModal
        recap={activeYearly}
        onClose={(recap) => {
          if (manualYearly) {
            setManualYearly(null);
          } else {
            onDismissYearly?.(recap);
          }
        }}
      />
    </>
  );
}
