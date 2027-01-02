import React, { useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, Pressable, View } from 'react-native';
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { ArrowDown, ArrowUp, Award, ChevronLeft, Sparkles } from "lucide-react-native";
import { Header } from "@/components/ui/Header";
import { KuponiLoading } from "@/components/ui/KuponiLoading";
import { pushYearlyOpening } from "@/components/recap/MonthlyOpeningModal";
import { useCoupons } from "@/hooks/useCoupons";
import { useMonthlyBreakdown } from "@/hooks/useCouponUsage";
import { useMonthlySummaries } from "@/hooks/useMonthlySummaries";
import { useAppTheme } from "@/contexts/ThemeContext";
import { israelMonthLabel, israelYearMonth, previousYearMonth, shiftYearMonth } from "@/lib/israelTime";
import { formatIls } from "@/lib/formatIls";
import { yearlyRecap, yearlyRecapHasActivity } from "@/lib/yearlyRecap";
import { fonts, radii } from "@/lib/theme";
import { AppText as Text } from '@/components/AppText';
import { isRecapUnseen } from "@/lib/monthlyOpening";
import { getLocalLastSeenMonth } from "@/lib/monthlySummaries";

export function MonthlyRecapsScreen() {
  const router = useRouter();
  const { theme } = useAppTheme();
  const { data: coupons = [], isLoading } = useCoupons();
  const { data: breakdown = {}, isLoading: breakdownLoading } = useMonthlyBreakdown(coupons);
  const { data: summaries = [] } = useMonthlySummaries();

  const currentYm = israelYearMonth();
  const summaryByMonth = useMemo(() => new Map(summaries.map((s) => [s.month, s])), [summaries]);
  // The phone's own record of the last month the person saw. A recap dismissed with no connection
  // sets this and fails to reach the server, so without it the month keeps an unseen dot forever.
  const [lastSeenMonth, setLastSeenMonth] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void getLocalLastSeenMonth().then((month) => { if (active) setLastSeenMonth(month); });
    return () => { active = false; };
  }, []);

  // The Wrapped-style yearly story, offered when the year has anything to tell.
  const currentYear = Number(currentYm.slice(0, 4));
  const yearly = useMemo(
    () => yearlyRecap(coupons, breakdown, currentYear),
    [coupons, breakdown, currentYear]
  );
  const showYearlyBanner = !isLoading && !breakdownLoading && yearlyRecapHasActivity(yearly);

  // Last 12 months for the bar chart (oldest -> newest, right-to-left).
  const chartMonths = useMemo(() => {
    const list = Array.from({ length: 12 }, (_, i) => {
      const key = shiftYearMonth(currentYm, -(11 - i));
      const saved = Math.round(breakdown[key]?.saved ?? summaryByMonth.get(key)?.saved ?? 0);
      return {
        key,
        shortLabel: israelMonthLabel(key, false).slice(0, 3),
        saved,
      };
    });
    const max = Math.max(1, ...list.map((m) => m.saved));
    const bestKey = list.reduce((best, item) => (item.saved > best.saved ? item : best), list[0])?.key;
    return list.map((m) => ({
      ...m,
      pct: Math.round((m.saved / max) * 100),
      isBest: m.saved > 0 && m.key === bestKey,
    }));
  }, [breakdown, currentYm, summaryByMonth]);

  // All months from earliest activity up to current month, newest first.
  const historyRows = useMemo(() => {
    const keys = new Set<string>([currentYm]);
    for (const k of Object.keys(breakdown)) {
      if (k <= currentYm) keys.add(k);
    }
    for (const s of summaries) {
      if (s.month <= currentYm) keys.add(s.month);
    }
    const sorted = [...keys].sort((a, b) => (a > b ? -1 : a < b ? 1 : 0));
    return sorted.map((key) => {
      const saved = Math.round(breakdown[key]?.saved ?? summaryByMonth.get(key)?.saved ?? 0);
      const prevKey = previousYearMonth(key);
      const prevSaved = Math.round(breakdown[prevKey]?.saved ?? summaryByMonth.get(prevKey)?.saved ?? 0);
      const delta = saved - prevSaved;
      const isCurrent = key === currentYm;
      const serverRow = summaryByMonth.get(key);
      const unseen = isRecapUnseen({ month: key, isCurrent, saved, serverSeenAt: serverRow?.seen_at, lastSeenMonth });
      return {
        key,
        label: israelMonthLabel(key, true),
        saved,
        delta,
        isCurrent,
        unseen,
      };
    });
  }, [breakdown, currentYm, summaryByMonth, summaries, lastSeenMonth]);

  return (
    <SafeAreaView edges={[]} style={[styles.safe, { backgroundColor: theme.background }]}>
      <Header title="סיכומים חודשיים" showBack onBack={() => router.back()} />
      {isLoading || breakdownLoading ? (
        <KuponiLoading title="טוען היסטוריה" subtitle="אוסף את כל הסיכומים החודשיים" />
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          {/* The year's Wrapped, the way the big apps put it up front */}
          {showYearlyBanner && (
            <Pressable
              onPress={() => pushYearlyOpening(yearly)}
              accessibilityRole="button"
              accessibilityLabel={`צפה בסיכום השנתי של ${currentYear}`}
              style={[styles.yearlyBanner, { backgroundColor: theme.primary }]}
            >
              <View style={styles.yearlyBannerTop}>
                <Sparkles size={16} color="#fff" />
                <Text style={styles.yearlyBannerKicker}>הסיכום השנתי שלך</Text>
              </View>
              <Text style={styles.yearlyBannerYear}>{currentYear}</Text>
              <Text style={styles.yearlyBannerSub}>{formatIls(Math.round(yearly.totalSaved))} נחסכו השנה</Text>
              <View style={styles.yearlyBannerPill}>
                <ChevronLeft size={15} color={theme.primary} />
                <Text style={[styles.yearlyBannerPillText, { color: theme.primary }]}>פתח את הסטורי</Text>
              </View>
            </Pressable>
          )}

          {/* 12-month bar chart */}
          <View style={[styles.chartCard, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}>
            <Text style={[styles.sectionTitle, { color: theme.text }]}>12 החודשים האחרונים</Text>
            <View style={styles.barsRow}>
              {chartMonths.map((m) => (
                <Pressable
                  key={m.key}
                  onPress={() => router.push(`/monthly-recap?month=${m.key}` as any)}
                  style={styles.barCol}
                  accessibilityRole="button"
                  accessibilityLabel={`${m.shortLabel}: ${formatIls(m.saved)}`}
                >
                  {m.isBest && (
                    <View style={styles.peakTag}>
                      <Award size={10} color={theme.primary} />
                      <Text style={[styles.peakText, { color: theme.primary }]}>שיא</Text>
                    </View>
                  )}
                  <View style={styles.barTrack}>
                    <View
                      style={[
                        styles.barFill,
                        {
                          height: `${Math.max(6, m.pct)}%`,
                          backgroundColor: m.isBest ? theme.success : theme.primary,
                          opacity: m.saved > 0 ? 1 : 0.2,
                        },
                      ]}
                    />
                  </View>
                  <Text style={[styles.barLabel, { color: theme.textSubtle }]}>{m.shortLabel}</Text>
                </Pressable>
              ))}
            </View>
          </View>

          {/* Month cards newest -> oldest */}
          <View style={styles.list}>
            {historyRows.map((row) => (
              <Pressable
                key={row.key}
                onPress={() => router.push(`/monthly-recap?month=${row.key}` as any)}
                accessibilityRole="button"
                style={[styles.rowCard, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}
              >
                <ChevronLeft size={16} color={theme.textSubtle} />
                <View style={styles.rowRight}>
                  <View style={styles.rowTitleWrap}>
                    {row.unseen && <View style={[styles.unseenDot, { backgroundColor: theme.primary }]} />}
                    <Text style={[styles.rowTitle, { color: theme.text }]}>{row.label}</Text>
                    {row.isCurrent && (
                      <View style={[styles.liveBadge, { backgroundColor: theme.successBg }]}>
                        <Text style={[styles.liveBadgeText, { color: theme.successText }]}>בתהליך</Text>
                      </View>
                    )}
                  </View>
                  <View style={styles.rowMeta}>
                    <Text style={[styles.rowAmount, { color: theme.successText }]}>
                      {formatIls(row.saved)}
                    </Text>
                    {row.delta !== 0 && (
                      <View style={styles.deltaWrap}>
                        {row.delta > 0 ? (
                          <ArrowUp size={12} color={theme.success} />
                        ) : (
                          <ArrowDown size={12} color={theme.danger} />
                        )}
                        <Text
                          style={[
                            styles.deltaText,
                            { color: row.delta > 0 ? theme.success : theme.danger },
                          ]}
                        >
                          {formatIls(Math.abs(row.delta))}
                        </Text>
                      </View>
                    )}
                  </View>
                </View>
              </Pressable>
            ))}
          </View>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { padding: 16, paddingBottom: 120, gap: 16 },
  chartCard: { borderWidth: 1, borderRadius: radii.card, padding: 16, gap: 12 },
  sectionTitle: { fontFamily: fonts.bodyBold, fontSize: 16, textAlign: "right", writingDirection: "rtl" },
  barsRow: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", height: 130, paddingTop: 18 },
  barCol: { flex: 1, alignItems: "center", gap: 6 },
  peakTag: { flexDirection: "row-reverse", alignItems: "center", gap: 2, marginBottom: 2 },
  peakText: { fontFamily: fonts.bodyBold, fontSize: 10 },
  barTrack: { width: 12, height: 80, justifyContent: "flex-end", alignItems: "center" },
  barFill: { width: 10, borderRadius: 5 },
  barLabel: { fontFamily: fonts.body, fontSize: 10 },
  list: { gap: 10 },
  rowCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 1,
    borderRadius: radii.card,
    padding: 14,
  },
  rowRight: { flex: 1, alignItems: "flex-end", gap: 4 },
  rowTitleWrap: { flexDirection: "row-reverse", alignItems: "center", gap: 8 },
  unseenDot: { width: 8, height: 8, borderRadius: 4 },
  rowTitle: { fontFamily: fonts.bodyBold, fontSize: 15, writingDirection: "rtl" },
  liveBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  liveBadgeText: { fontFamily: fonts.bodyBold, fontSize: 11 },
  rowMeta: { flexDirection: "row-reverse", alignItems: "center", gap: 10 },
  rowAmount: { fontFamily: fonts.display, fontSize: 18, fontWeight: "700" },
  deltaWrap: { flexDirection: "row-reverse", alignItems: "center", gap: 2 },
  deltaText: { fontFamily: fonts.body, fontSize: 12 },
  yearlyBanner: {
    borderRadius: radii.card,
    padding: 18,
    gap: 6,
  },
  yearlyBannerTop: { flexDirection: "row-reverse", alignItems: "center", gap: 6 },
  yearlyBannerKicker: { fontFamily: fonts.bodyBold, fontSize: 13, color: "rgba(255,255,255,0.9)", writingDirection: "rtl" },
  yearlyBannerYear: { fontFamily: fonts.display, fontSize: 42, lineHeight: 46, color: "#fff", textAlign: "right", letterSpacing: -1 },
  yearlyBannerSub: { fontFamily: fonts.body, fontSize: 13, color: "rgba(255,255,255,0.9)", textAlign: "right", writingDirection: "rtl" },
  yearlyBannerPill: { alignSelf: "flex-start", flexDirection: "row-reverse", alignItems: "center", gap: 4, backgroundColor: "#fff", borderRadius: 99, paddingHorizontal: 14, paddingVertical: 8, marginTop: 6 },
  yearlyBannerPillText: { fontFamily: fonts.bodyBold, fontSize: 13, writingDirection: "rtl" },
});