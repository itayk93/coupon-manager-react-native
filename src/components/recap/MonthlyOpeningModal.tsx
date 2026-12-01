import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeInUp,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { Award, Calendar, Coins, Gift, ShieldAlert, Sparkles, TrendingUp, X } from "lucide-react-native";
import { Kuponi } from "@/components/ui/Kuponi";
import { IlsAmount } from "@/components/ui/IlsAmount";
import { formatIls } from "@/lib/formatIls";
import { israelMonthLabel, previousYearMonth } from "@/lib/israelTime";
import type { MonthlyRecap } from "@/lib/monthlyRecap";
import { fonts, radii } from "@/lib/theme";

const TOTAL_STAGES = 5;
const STAGE_DURATION_MS = 3200;

type Listener = (recap: MonthlyRecap) => void;
const listeners = new Set<Listener>();

export function pushMonthlyOpening(recap: MonthlyRecap): void {
  listeners.forEach((fn) => fn(recap));
}

function CoinParticle({ index, active, reducedMotion }: { index: number; active: boolean; reducedMotion: boolean }) {
  const y = useSharedValue(-40);
  const opacity = useSharedValue(0);
  const leftPct = 15 + ((index * 17) % 70);

  useEffect(() => {
    if (!active || reducedMotion) {
      opacity.value = 0;
      return;
    }
    const delay = (index % 5) * 180;
    y.value = -40;
    opacity.value = 0;
    y.value = withDelay(delay, withRepeat(withTiming(190, { duration: 1400, easing: Easing.in(Easing.quad) }), 2, false));
    opacity.value = withDelay(
      delay,
      withRepeat(withTiming(1, { duration: 300 }), 2, false)
    );
  }, [active, index, opacity, reducedMotion, y]);

  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: y.value }],
    opacity: opacity.value,
  }));

  return (
    <Animated.View style={[styles.coin, { left: `${leftPct}%` }, style]} pointerEvents="none">
      <Coins size={18} color="#fbbf24" />
    </Animated.View>
  );
}

function ComparisonBar({
  label,
  value,
  maxValue,
  accent,
  active,
  reducedMotion,
}: {
  label: string;
  value: number;
  maxValue: number;
  accent: boolean;
  active: boolean;
  reducedMotion: boolean;
}) {
  const targetHeight = Math.max(12, Math.round((value / Math.max(1, maxValue)) * 130));
  const height = useSharedValue(reducedMotion ? targetHeight : 10);

  useEffect(() => {
    if (!active) return;
    height.value = reducedMotion
      ? targetHeight
      : withSpring(targetHeight, { damping: 14, stiffness: 120 });
  }, [active, height, reducedMotion, targetHeight]);

  const barStyle = useAnimatedStyle(() => ({
    height: height.value,
  }));

  return (
    <View style={styles.barCol}>
      <Text style={styles.barAmount}>{formatIls(Math.round(value))}</Text>
      <View style={styles.barTrack}>
        <Animated.View
          style={[
            styles.barFill,
            accent ? styles.barFillAccent : styles.barFillMuted,
            barStyle,
          ]}
        />
      </View>
      <Text style={styles.barLabel}>{label}</Text>
    </View>
  );
}

export function MonthlyOpeningModal({
  recap,
  onClose,
}: {
  recap: MonthlyRecap | null;
  onClose: (recap: MonthlyRecap) => void;
}) {
  const router = useRouter();
  const [stage, setStage] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled()
      .then(setReducedMotion)
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (recap) setStage(0);
  }, [recap]);

  const handleClose = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    if (recap) onClose(recap);
  }, [onClose, recap]);

  const goNext = useCallback(() => {
    if (Platform.OS !== "web") {
      void Haptics.selectionAsync().catch(() => {});
    }
    setStage((prev) => (prev + 1 < TOTAL_STAGES ? prev + 1 : prev));
  }, []);

  const goPrev = useCallback(() => {
    setStage((prev) => (prev > 0 ? prev - 1 : 0));
  }, []);

  useEffect(() => {
    if (!recap || reducedMotion) return;
    if (stage >= TOTAL_STAGES - 1) return;
    timerRef.current = setTimeout(() => {
      setStage((prev) => (prev + 1 < TOTAL_STAGES ? prev + 1 : prev));
    }, STAGE_DURATION_MS);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [recap, reducedMotion, stage]);

  useEffect(() => {
    if (!recap || reducedMotion || Platform.OS === "web") return;
    if (stage === 1 && recap.saved > 0) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }
  }, [recap, reducedMotion, stage]);

  const prevLabel = useMemo(
    () => (recap ? israelMonthLabel(previousYearMonth(recap.key), false) : ""),
    [recap]
  );

  if (!recap) return null;

  const isQuiet = recap.saved <= 0 && recap.giftsUsed <= 0;
  const maxBar = Math.max(1, recap.saved, recap.previousSaved);

  return (
    <Modal visible transparent={false} animationType="fade" statusBarTranslucent onRequestClose={handleClose}>
      <LinearGradient colors={["#062c30", "#0b464c", "#072226"]} style={styles.root}>
        <SafeAreaView style={styles.safe}>
          {/* Story progress bars */}
          <View style={styles.progressRow}>
            {Array.from({ length: TOTAL_STAGES }, (_, idx) => (
              <View key={idx} style={styles.progressTrack}>
                <View
                  style={[
                    styles.progressFill,
                    idx < stage && styles.progressDone,
                    idx === stage && styles.progressActive,
                  ]}
                />
              </View>
            ))}
          </View>

          <View style={styles.topBar}>
            <TouchableOpacity
              onPress={handleClose}
              accessibilityRole="button"
              accessibilityLabel="דלג וסגור"
              style={styles.skipBtn}
            >
              <X size={18} color="#cbd5e1" />
              <Text style={styles.skipText}>דלג</Text>
            </TouchableOpacity>
            <Text style={styles.monthPill}>{recap.label}</Text>
          </View>

          {/* Tap zones for next / prev */}
          <View style={styles.stageContainer}>
            <Pressable
              style={styles.tapZoneRight}
              onPress={goPrev}
              accessibilityLabel="שלב קודם"
            />
            <Pressable
              style={styles.tapZoneLeft}
              onPress={stage < TOTAL_STAGES - 1 ? goNext : undefined}
              accessibilityLabel="שלב הבא"
            />

            {stage === 0 && (
              <Animated.View entering={reducedMotion ? undefined : FadeInUp.duration(350)} style={styles.stageContent}>
                <Kuponi state="cheering" size="large" />
                <View style={styles.calendarCard}>
                  <Calendar size={22} color="#5eead4" />
                  <Text style={styles.calendarTitle}>{recap.label}</Text>
                </View>
                <Text style={styles.heroTitle}>בוא נראה איך היה {recap.shortLabel}</Text>
                <Text style={styles.heroSub}>הקש בצד שמאל להמשך</Text>
              </Animated.View>
            )}

            {stage === 1 && (
              <Animated.View entering={reducedMotion ? undefined : FadeIn.duration(300)} style={styles.stageContent}>
                <View style={styles.coinStage}>
                  {Array.from({ length: 8 }, (_, i) => (
                    <CoinParticle key={i} index={i} active={stage === 1 && !isQuiet} reducedMotion={reducedMotion} />
                  ))}
                  <Kuponi state={isQuiet ? "talking" : "cheering"} size="medium" />
                </View>

                {recap.isBestMonth && (
                  <View style={styles.bestBadge}>
                    <Sparkles size={15} color="#fde047" />
                    <Text style={styles.bestBadgeText}>שיא חדש!</Text>
                  </View>
                )}

                {isQuiet ? (
                  <>
                    <Text style={styles.heroTitle}>חודש שקט</Text>
                    <Text style={styles.heroSub}>לא נרשם חיסכון החודש — הארנק מחכה לך בחודש החדש.</Text>
                  </>
                ) : recap.saved > 0 ? (
                  <>
                    <Text style={styles.stageKicker}>חסכת ב{recap.shortLabel}</Text>
                    <IlsAmount
                      value={Math.round(recap.saved)}
                      animate={!reducedMotion}
                      countFromZero={!reducedMotion}
                      style={styles.bigAmount}
                      currencyStyle={styles.bigCurrency}
                    />
                    {recap.giftsUsed > 0 && (
                      <View style={styles.subChip}>
                        <Gift size={14} color="#99f6e4" />
                        <Text style={styles.subChipText}>
                          ועוד {formatIls(Math.round(recap.giftsUsed))} ממתנות והטבות
                        </Text>
                      </View>
                    )}
                  </>
                ) : (
                  <>
                    <Text style={styles.stageKicker}>קיבלת ושימשת ב{recap.shortLabel}</Text>
                    <IlsAmount
                      value={Math.round(recap.giftsUsed)}
                      animate={!reducedMotion}
                      countFromZero={!reducedMotion}
                      style={styles.bigAmount}
                      currencyStyle={styles.bigCurrency}
                    />
                  </>
                )}
              </Animated.View>
            )}

            {stage === 2 && (
              <Animated.View entering={reducedMotion ? undefined : FadeInDown.duration(320)} style={styles.stageContent}>
                <TrendingUp size={28} color="#5eead4" />
                <Text style={styles.heroTitle}>מול {prevLabel}</Text>
                <View style={styles.barsRow}>
                  <ComparisonBar
                    label={prevLabel}
                    value={recap.previousSaved}
                    maxValue={maxBar}
                    accent={false}
                    active={stage === 2}
                    reducedMotion={reducedMotion}
                  />
                  <ComparisonBar
                    label={recap.shortLabel}
                    value={recap.saved}
                    maxValue={maxBar}
                    accent
                    active={stage === 2}
                    reducedMotion={reducedMotion}
                  />
                </View>
                <Text style={styles.heroSub}>
                  {recap.previousSaved === 0 && recap.saved > 0
                    ? "חודש ראשון שנמדד — אחלה התחלה!"
                    : recap.delta > 0
                      ? `${formatIls(Math.round(recap.delta))} יותר מ${prevLabel}`
                      : recap.delta < 0
                        ? `${prevLabel} היה חזק, נחזור לשם`
                        : `בדיוק כמו ${prevLabel}`}
                </Text>
              </Animated.View>
            )}

            {stage === 3 && (
              <Animated.View entering={reducedMotion ? undefined : FadeInUp.duration(320)} style={styles.stageContent}>
                <Text style={styles.heroTitle}>הרגעים של {recap.shortLabel}</Text>
                <View style={styles.highlightsBox}>
                  {recap.topCompany && recap.topCompanySaved > 0 && (
                    <View style={styles.highlightRow}>
                      <Text style={styles.highlightValue}>{formatIls(Math.round(recap.topCompanySaved))}</Text>
                      <Text style={styles.highlightLabel}>השיאנית: {recap.topCompany}</Text>
                    </View>
                  )}
                  <View style={styles.highlightRow}>
                    <Text style={styles.highlightValue}>{recap.usageCount}</Text>
                    <Text style={styles.highlightLabel}>שימושים שנרשמו</Text>
                  </View>
                  {recap.oneTimeCount > 0 && (
                    <View style={styles.highlightRow}>
                      <Text style={styles.highlightValue}>{recap.oneTimeCount}</Text>
                      <Text style={styles.highlightLabel}>קופונים חד-פעמיים מומשו</Text>
                    </View>
                  )}
                  {recap.rescuedCount > 0 && (
                    <View style={styles.highlightRow}>
                      <Text style={styles.highlightValue}>{recap.rescuedCount}</Text>
                      <Text style={styles.highlightLabel}>הוצלו רגע לפני שפגו</Text>
                    </View>
                  )}
                  {recap.missingCostCount > 0 && (
                    <View style={styles.warningPill}>
                      <Text style={styles.warningText}>
                        {recap.missingCostCount} קופונים שנוצלו בלי עלות — הוסף עלות כדי לספור אותם
                      </Text>
                    </View>
                  )}
                </View>
              </Animated.View>
            )}

            {stage === 4 && (
              <Animated.View entering={reducedMotion ? undefined : FadeIn.duration(320)} style={styles.stageContent}>
                {recap.clean ? (
                  <>
                    <View style={styles.medalCircle}>
                      <Award size={44} color="#fde047" />
                    </View>
                    <Text style={styles.heroTitle}>חודש נקי!</Text>
                    <Text style={styles.heroSub}>אף קופון לא פג בלי שנוצל ב{recap.shortLabel}.</Text>
                  </>
                ) : (
                  <>
                    <Kuponi state="concerned" size="medium" />
                    <View style={styles.lostPill}>
                      <ShieldAlert size={18} color="#fca5a5" />
                      <Text style={styles.lostTitle}>
                        {formatIls(Math.round(recap.lostValue))} פגו בלי שנוצלו
                      </Text>
                    </View>
                    <Text style={styles.heroSub}>
                      {recap.lostCount === 1
                        ? "קופון אחד הגיע לתאריך שלו."
                        : `${recap.lostCount} קופונים הגיעו לתאריך שלהם.`}
                    </Text>
                    <TouchableOpacity
                      onPress={() => {
                        handleClose();
                        router.push("/at-risk");
                      }}
                      style={styles.secondaryBtn}
                    >
                      <Text style={styles.secondaryBtnText}>מה בסכנה עכשיו</Text>
                    </TouchableOpacity>
                  </>
                )}

                <View style={styles.footerActions}>
                  <TouchableOpacity
                    onPress={() => {
                      handleClose();
                      router.push("/monthly-recaps");
                    }}
                    style={styles.secondaryBtn}
                  >
                    <Text style={styles.secondaryBtnText}>לסיכומים הקודמים</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={handleClose} style={styles.primaryBtn}>
                    <Text style={styles.primaryBtnText}>סגור</Text>
                  </TouchableOpacity>
                </View>
              </Animated.View>
            )}
          </View>
        </SafeAreaView>
      </LinearGradient>
    </Modal>
  );
}

export function MonthlyOpeningHost({
  autoRecap,
  onDismissAuto,
}: {
  autoRecap: MonthlyRecap | null;
  onDismissAuto: (recap: MonthlyRecap) => void;
}) {
  const [manualRecap, setManualRecap] = useState<MonthlyRecap | null>(null);

  useEffect(() => {
    const listener: Listener = (recap) => setManualRecap(recap);
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, []);

  const active = manualRecap ?? autoRecap;

  return (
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
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  safe: { flex: 1, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 24 },
  progressRow: { flexDirection: "row-reverse", gap: 6, marginBottom: 14 },
  progressTrack: { flex: 1, height: 3, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.22)", overflow: "hidden" },
  progressFill: { height: "100%", width: "0%", backgroundColor: "#5eead4" },
  progressDone: { width: "100%" },
  progressActive: { width: "100%", backgroundColor: "#ffffff" },
  topBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", zIndex: 10 },
  skipBtn: { flexDirection: "row", alignItems: "center", gap: 4, padding: 6 },
  skipText: { fontFamily: fonts.bodyBold, fontSize: 14, color: "#cbd5e1" },
  monthPill: { fontFamily: fonts.bodyBold, fontSize: 13, color: "#99f6e4", backgroundColor: "rgba(255,255,255,0.1)", paddingHorizontal: 12, paddingVertical: 5, borderRadius: 999 },
  stageContainer: { flex: 1, justifyContent: "center", alignItems: "center", position: "relative" },
  tapZoneRight: { position: "absolute", top: 0, bottom: 80, right: 0, width: "35%", zIndex: 5 },
  tapZoneLeft: { position: "absolute", top: 0, bottom: 80, left: 0, width: "65%", zIndex: 5 },
  stageContent: { width: "100%", alignItems: "center", gap: 16, zIndex: 6, pointerEvents: "box-none" },
  calendarCard: { flexDirection: "row-reverse", alignItems: "center", gap: 8, backgroundColor: "rgba(255,255,255,0.12)", paddingHorizontal: 18, paddingVertical: 10, borderRadius: radii.card },
  calendarTitle: { fontFamily: fonts.display, fontSize: 20, fontWeight: "700", color: "#ffffff" },
  heroTitle: { fontFamily: fonts.display, fontSize: 28, fontWeight: "800", color: "#ffffff", textAlign: "center", writingDirection: "rtl" },
  heroSub: { fontFamily: fonts.body, fontSize: 15, color: "#ccfbf1", textAlign: "center", writingDirection: "rtl", maxWidth: 300 },
  coinStage: { width: 220, height: 150, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  coin: { position: "absolute", top: 0 },
  bestBadge: { flexDirection: "row-reverse", alignItems: "center", gap: 6, backgroundColor: "rgba(250, 204, 21, 0.2)", paddingHorizontal: 12, paddingVertical: 4, borderRadius: 999 },
  bestBadgeText: { fontFamily: fonts.bodyBold, fontSize: 13, color: "#fde047" },
  stageKicker: { fontFamily: fonts.bodyBold, fontSize: 16, color: "#99f6e4", textAlign: "center" },
  bigAmount: { fontFamily: fonts.display, fontSize: 52, fontWeight: "800", color: "#ffffff", textAlign: "center" },
  bigCurrency: { fontSize: 30, color: "#5eead4" },
  subChip: { flexDirection: "row-reverse", alignItems: "center", gap: 6, backgroundColor: "rgba(255,255,255,0.1)", paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 },
  subChipText: { fontFamily: fonts.body, fontSize: 13, color: "#ccfbf1" },
  barsRow: { flexDirection: "row-reverse", gap: 36, alignItems: "flex-end", paddingVertical: 12 },
  barCol: { alignItems: "center", gap: 8 },
  barAmount: { fontFamily: fonts.bodyBold, fontSize: 14, color: "#ffffff" },
  barTrack: { width: 52, height: 136, justifyContent: "flex-end", alignItems: "center" },
  barFill: { width: 44, borderRadius: 12 },
  barFillAccent: { backgroundColor: "#2dd4bf" },
  barFillMuted: { backgroundColor: "rgba(255,255,255,0.28)" },
  barLabel: { fontFamily: fonts.body, fontSize: 13, color: "#cbd5e1" },
  highlightsBox: { width: "100%", maxWidth: 340, backgroundColor: "rgba(255,255,255,0.1)", borderRadius: radii.card, padding: 16, gap: 12 },
  highlightRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  highlightLabel: { fontFamily: fonts.body, fontSize: 14, color: "#e2e8f0", writingDirection: "rtl" },
  highlightValue: { fontFamily: fonts.display, fontSize: 18, fontWeight: "700", color: "#5eead4" },
  warningPill: { backgroundColor: "rgba(251, 191, 36, 0.16)", padding: 10, borderRadius: 12 },
  warningText: { fontFamily: fonts.body, fontSize: 12, color: "#fde68a", textAlign: "right", writingDirection: "rtl" },
  medalCircle: { width: 84, height: 84, borderRadius: 42, backgroundColor: "rgba(250, 204, 21, 0.16)", alignItems: "center", justifyContent: "center" },
  lostPill: { flexDirection: "row-reverse", alignItems: "center", gap: 8, backgroundColor: "rgba(239, 68, 68, 0.18)", paddingHorizontal: 14, paddingVertical: 8, borderRadius: radii.card },
  lostTitle: { fontFamily: fonts.bodyBold, fontSize: 16, color: "#fecaca" },
  footerActions: { flexDirection: "row-reverse", gap: 12, marginTop: 12 },
  primaryBtn: { backgroundColor: "#2dd4bf", paddingHorizontal: 24, paddingVertical: 12, borderRadius: radii.card },
  primaryBtnText: { fontFamily: fonts.bodyBold, fontSize: 15, color: "#042f2e" },
  secondaryBtn: { backgroundColor: "rgba(255,255,255,0.14)", paddingHorizontal: 18, paddingVertical: 12, borderRadius: radii.card },
  secondaryBtnText: { fontFamily: fonts.bodyBold, fontSize: 14, color: "#ffffff" },
});
