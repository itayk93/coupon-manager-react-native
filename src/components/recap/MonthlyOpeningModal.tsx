import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Modal } from "react-native";
import { useRouter } from "expo-router";
import { RecapStoryPlayer } from "./RecapStoryPlayer";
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
  const story = useMemo(() => (recap ? buildMonthlyStory(recap) : null), [recap]);
  const handleClose = useCallback(() => {
    if (recap) onClose(recap);
  }, [onClose, recap]);

  if (!recap || !story) return null;

  return (
    <Modal visible transparent={false} animationType="fade" statusBarTranslucent onRequestClose={handleClose}>
      <RecapStoryPlayer
        story={story}
        onClose={handleClose}
        onShowHistory={() => {
          handleClose();
          router.push("/monthly-recaps");
        }}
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
  const story = useMemo(() => (recap ? buildYearlyStory(recap) : null), [recap]);
  const handleClose = useCallback(() => {
    if (recap) onClose(recap);
  }, [onClose, recap]);

  if (!recap || !story) return null;

  return (
    <Modal visible transparent={false} animationType="fade" statusBarTranslucent onRequestClose={handleClose}>
      <RecapStoryPlayer
        story={story}
        onClose={handleClose}
        onShowHistory={() => {
          handleClose();
          router.push("/monthly-recaps");
        }}
      />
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
