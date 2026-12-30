import React, { useMemo, useState } from "react";
import { View, StyleSheet, ScrollView, Pressable, Animated, Easing } from 'react-native';
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import {
  TrendingUp,
  Sparkles,
  CheckCircle2,
  WalletCards,
  PieChart as PieIcon,
} from "lucide-react-native";
import { useCoupons } from "@/hooks/useCoupons";
import { useAppTheme } from "@/contexts/ThemeContext";
import { useContentStyle, useResponsive } from "@/hooks/useResponsive";
import { fonts, radii, shadows } from "@/lib/theme";
import { formatIls, formatIlsCompact } from "@/lib/formatIls";
import { PressableScale } from "@/components/ui/PressableScale";
import { IlsAmount } from "@/components/ui/IlsAmount";
import {
  KpiDrilldownModal,
  type KpiConfig,
  type KpiMonthSelection,
} from "@/components/dashboard/KpiDrilldownModal";
import { CompanySavingsBreakdown } from "@/components/dashboard/CompanySavingsBreakdown";
import { StatusDrilldownModal } from "@/components/dashboard/StatusDrilldownModal";
import type { CouponStatusFilter } from "@/components/dashboard/StatusDrilldownModal";
import type { DecryptedCoupon } from "@/hooks/useCoupons";
import { couponRouteId } from "@/lib/entityId";
import { isCouponExpired, isCouponUsed, couponUsedValue, totalRemainingValue } from "@/lib/couponTotals";
import { useCouponSales } from "@/hooks/useCouponSales";
import { Kuponi } from "@/components/ui/Kuponi";
import { useSavingsByMonth } from "@/hooks/useCouponUsage";
import { israelMonthLabel, israelYearMonth, shiftYearMonth } from "@/lib/israelTime";
import { isReceivedCoupon, receivedGiftValue, totalRealizedSavings } from "@/lib/couponSavings";
import { formatExpiredCouponCount } from "@/lib/hebrewCount";
import { AppText as Text } from '@/components/AppText';

/** Space between the four figures at the top, in points. */
const KPI_GAP = 10;

function KpiSkeletonCard({ width }: { width: number }) {
  const { theme } = useAppTheme();
  const pulse = React.useRef(new Animated.Value(0.45)).current;

  React.useEffect(() => {
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.9, duration: 650, easing: Easing.inOut(Easing.quad), useNativeDriver: false }),
        Animated.timing(pulse, { toValue: 0.45, duration: 650, easing: Easing.inOut(Easing.quad), useNativeDriver: false }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [pulse]);

  return (
    <View
      style={[styles.kpiCard, { width, backgroundColor: theme.card, borderColor: theme.cardBorder }]}
      accessibilityLabel="טוען נתונים"
    >
      <Animated.View style={{ width: "55%", height: 10, borderRadius: 5, backgroundColor: theme.surfaceAlt, opacity: pulse }} />
      <Animated.View style={{ width: "70%", height: 22, borderRadius: 8, marginTop: 10, backgroundColor: theme.surfaceAlt, opacity: pulse }} />
    </View>
  );
}

export function StatisticsScreen() {
  const router = useRouter();
  const { theme } = useAppTheme();
  const contentStyle = useContentStyle("grid");
  const { columns, columnWidth, isCompact } = useResponsive();
  // Two figures across a phone, as drawn; all four in a row once an iPad can
  // hold them.
  const kpiWidth = columnWidth(isCompact ? 2 : columns(130, 4, KPI_GAP), KPI_GAP);
  const { data: coupons = [], isLoading: couponsLoading } = useCoupons();
  const { data: sales = [] } = useCouponSales();
  const [activeKpi, setActiveKpi] = useState<KpiConfig | null>(null);
  const [activeMonth, setActiveMonth] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<CouponStatusFilter | null>(null);
  const [expandedYear, setExpandedYear] = useState<string | null>(null);
  const [selectedMonth, setSelectedMonth] = useState<KpiMonthSelection | null>(null);

  const handleOpenCoupon = (coupon: DecryptedCoupon) => {
    // The sheet belongs to this screen; leaving it open would sit over the
    // coupon once it is pushed.
    setActiveKpi(null);
    router.push(`/coupons/${couponRouteId(coupon)}`);
  };

  const totalValue = useMemo(
    () => coupons.reduce((sum, c) => sum + (c.value || 0), 0),
    [coupons]
  );
  const usedValue = useMemo(
    () => coupons.reduce((sum, c) => sum + couponUsedValue(c), 0),
    [coupons]
  );
  // Saved = bought below face value, on the part actually spent. Coupons that
  // cost nothing are money received, shown on their own (see couponSavings).
  const totalSavings = useMemo(() => totalRealizedSavings(coupons), [coupons]);
  // A gift is money received. A one-time coupon is an item: counted in the list,
  // never added to the figure (see couponSavings).
  const gifts = useMemo(() => coupons.filter(isReceivedCoupon), [coupons]);
  const giftValue = useMemo(() => gifts.reduce((sum, c) => sum + receivedGiftValue(c), 0), [gifts]);
  const { data: savingsMonths = {} } = useSavingsByMonth(coupons);
  // "יתרה זמינה" is money that can be spent now: used and expired coupons are
  // excluded, unlike "סך שווי קופונים" which is the face value of everything.
  const remainingValue = totalRemainingValue(coupons);
  const saleStats = useMemo(() => {
    const completed = sales.filter((sale) => sale.status === "completed");
    return {
      count: completed.length,
      revenue: completed.reduce((sum, sale) => sum + sale.sale_price, 0),
      profit: completed.reduce((sum, sale) => sum + sale.sale_price - sale.coupon_cost_snapshot, 0),
      faceValue: completed.reduce((sum, sale) => sum + sale.coupon_value_snapshot, 0),
    };
  }, [sales]);

  const statusStats = useMemo(() => {
    let active = 0;
    let fullyUsed = 0;
    let expired = 0;

    coupons.forEach((c) => {
      if (isCouponUsed(c)) {
        fullyUsed++;
      } else if (isCouponExpired(c)) {
        expired++;
      } else {
        active++;
      }
    });

    return { active, fullyUsed, expired };
  }, [coupons]);

  // "חיסכון חודשי" — money saved in each of the last six months, dated by when
  // it was spent rather than by when the coupon was added.
  const monthlyTrend = useMemo(() => {
    const currentYm = israelYearMonth();
    const months = Array.from({ length: 6 }, (_, i) => {
      const key = shiftYearMonth(currentYm, -(5 - i));
      return {
        key,
        shortLabel: israelMonthLabel(key, false).slice(0, 3),
        fullLabel: israelMonthLabel(key, true),
        value: 0,
      };
    });
    months.forEach((m) => {
      m.value = savingsMonths[m.key] ?? 0;
    });
    const max = Math.max(1, ...months.map((m) => m.value));
    return months.map((m) => ({ ...m, pct: Math.round((m.value / max) * 100) }));
  }, [savingsMonths]);

  const savingsStory = useMemo(() => {
    const current = monthlyTrend.at(-1)?.value ?? 0;
    const previous = monthlyTrend.at(-2)?.value ?? 0;
    if (current > previous) {
      return {
        state: "cheering" as const,
        title: "החיסכון החודשי עלה",
        text: `חסכת ${formatIls(current - previous)} יותר מהחודש הקודם.`,
      };
    }
    if (statusStats.expired > 0) {
      return {
        state: "expired" as const,
        title: formatExpiredCouponCount(statusStats.expired),
        text: "שווה לבדוק את הקופונים הפעילים לפני התאריך הבא.",
      };
    }
    if (statusStats.active > 0) {
      return {
        state: "relieved" as const,
        title: "מעולה! אף קופון לא התפספס",
        text: "כל הקופונים שלך בתוקף. ככה ממשיכים.",
      };
    }
    return {
      state: "talking" as const,
      title: "כל חיסכון מתחיל במימוש",
      text: "כאן יופיע הסיפור החודשי שלך ככל שישתמשו בקופונים.",
    };
  }, [monthlyTrend, statusStats.expired, statusStats.active]);

  const kpiConfigs: KpiConfig[] = [
    { key: "remaining", title: "יתרה זמינה" },
    { key: "savings", title: "חיסכון מצטבר" },
    { key: "used", title: "סך הכל נוצל" },
    { key: "value", title: "סך שווי קופונים" },
    { key: "gift", title: "קופונים שקיבלת במתנה" },
  ];

  return (
    <SafeAreaView edges={["top"]} style={[styles.safeArea, { backgroundColor: theme.background }]}>
      <View style={styles.titleRow}>
        <Text style={[styles.pageTitle, { color: theme.text }]}>על מה חסכת</Text>
      </View>

      <ScrollView
        style={styles.container}
        contentContainerStyle={[styles.scrollContent, contentStyle]}
        showsVerticalScrollIndicator={false}
      >
        {/* The story card is the way into the milestone history: the numbers
            below are where the wallet stands, and that page is how it got
            here. */}
        <Pressable
          onPress={() => router.push("/milestones")}
          style={[styles.mascotStory, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}
          accessibilityRole="button"
          accessibilityLabel={`${savingsStory.title}. ${savingsStory.text}. מעבר לאבני הדרך`}
        >
          <Kuponi
            state={savingsStory.state}
            size="small"
            loop={savingsStory.state !== "expired"}
          />
          <View style={styles.mascotStoryCopy}>
            <Text style={[styles.mascotStoryTitle, { color: theme.text }]}>{savingsStory.title}</Text>
            <Text style={[styles.mascotStoryText, { color: theme.textMuted }]}>{savingsStory.text}</Text>
            <Text style={[styles.mascotStoryLink, { color: theme.primary }]}>אבני הדרך שלי</Text>
          </View>
        </Pressable>

        {/* KPI Top 4-Grid */}
        <View style={styles.kpiGrid}>
          {[
            { config: kpiConfigs[0], label: "יתרה זמינה", value: remainingValue, color: theme.text, icon: <WalletCards size={16} color={theme.primary} /> },
            { config: kpiConfigs[1], label: "חיסכון מצטבר", value: totalSavings, color: theme.success, icon: <Sparkles size={16} color={theme.success} /> },
            { config: kpiConfigs[2], label: "סך הכל נוצל", value: usedValue, color: theme.text, icon: <CheckCircle2 size={16} color={theme.primary} /> },
            { config: kpiConfigs[3], label: "סך שווי קופונים", value: totalValue, color: theme.text, icon: <TrendingUp size={16} color={theme.warning} /> },
          ].map((kpi) => (
            couponsLoading ? (
              <KpiSkeletonCard key={kpi.config.key} width={kpiWidth} />
            ) : (
            <PressableScale
              key={kpi.config.key}
              haptic
              accessibilityRole="button"
              accessibilityLabel={kpi.label}
              onPress={() => setActiveKpi(kpi.config)}
              style={[
                styles.kpiCard,
                { width: kpiWidth },
                {
                  backgroundColor: theme.card,
                  borderColor: theme.cardBorder,
                },
              ]}
            >
              <View style={styles.kpiHeader}>
                <Text style={[styles.kpiLabel, { color: theme.textMuted }]}>{kpi.label}</Text>
                {kpi.icon}
              </View>
              <IlsAmount
                value={kpi.value}
                style={[styles.kpiValue, { color: kpi.color }]}
                maxFontSizeMultiplier={1.3}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.72}
              />
            </PressableScale>
            )
          ))}
        </View>

        {gifts.length > 0 ? (
          <PressableScale
            haptic
            accessibilityRole="button"
            accessibilityLabel="קופונים שקיבלת במתנה"
            onPress={() => setActiveKpi(kpiConfigs[4])}
            style={[styles.giftRow, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}
          >
            <Text style={[styles.giftLabel, { color: theme.textMuted }]}>
              קיבלת במתנה · {gifts.length} קופונים שלא עלו לך כסף
            </Text>
            {giftValue > 0 ? (
              <IlsAmount value={giftValue} style={[styles.giftValue, { color: theme.text }]} maxFontSizeMultiplier={1.3} />
            ) : null}
          </PressableScale>
        ) : null}

        {/* Monthly savings */}
        <View style={[styles.sectionCard, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}>
          <View style={styles.sectionHeader}>
            <Pressable
              onPress={() => router.push("/monthly-recaps")}
              accessibilityRole="button"
              style={{ flexDirection: "row-reverse", alignItems: "center", gap: 2 }}
            >
              <Text style={{ fontFamily: fonts.bodyBold, fontSize: 13, color: theme.primary }}>לכל הסיכומים</Text>
            </Pressable>
            <Text style={[styles.sectionTitle, { color: theme.text }]}>חיסכון חודשי</Text>
          </View>

          <View style={styles.barsRow}>
            {monthlyTrend.map((m) => {
              const isActive = activeMonth === m.key;
              return (
                <PressableScale
                  key={m.key}
                  haptic
                  // A column is narrow, so it takes a deeper dip than a card
                  // before the movement is legible at all.
                  scaleTo={0.92}
                  accessibilityRole="button"
                  accessibilityLabel={`${m.fullLabel}: ${formatIls(m.value)}`}
                  onPress={() => setActiveMonth(isActive ? null : m.key)}
                  style={styles.barCol}
                >
                  <View style={styles.barTrack}>
                    <View
                      style={[
                        styles.bar,
                        {
                          height: `${Math.max(m.pct, 2)}%`,
                          backgroundColor: isActive ? theme.primaryDark : theme.primary,
                          opacity: activeMonth && !isActive ? 0.55 : 1,
                        },
                      ]}
                    />
                  </View>
                  <Text style={[styles.barLabel, { color: theme.textSubtle }]}>{m.shortLabel}</Text>
                </PressableScale>
              );
            })}
          </View>

          {/* The readout sits under the bars, where the tapped bar is: above
              them it pushed the whole chart down on every tap, and read as a
              header rather than as the answer to the tap. */}
          {activeMonth ? (
            <Text
              style={[styles.monthReadout, { color: theme.text }]}
              maxFontSizeMultiplier={1.3}
            >
              {`בחודש ${monthlyTrend.find((m) => m.key === activeMonth)?.fullLabel} חסכת `}
              <Text style={{ color: theme.primary }}>
                {formatIls(monthlyTrend.find((m) => m.key === activeMonth)?.value || 0)}
              </Text>
            </Text>
          ) : (
            <Text style={[styles.monthReadout, { color: theme.textSubtle }]}>
              נגעו בעמודה כדי לראות כמה חסכתם באותו חודש
            </Text>
          )}
        </View>

        {/* Status Distribution */}
        <View
          style={[
            styles.sectionCard,
            {
              backgroundColor: theme.card,
              borderColor: theme.cardBorder,
            },
          ]}
        >
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: theme.text }]}>
              התפלגות סטטוס קופונים
            </Text>
            <PieIcon size={18} color={theme.primary} />
          </View>

          <View style={styles.statusDistributionRow}>
            <PressableScale
              haptic
              scaleTo={0.93}
              accessibilityRole="button"
              accessibilityLabel="פעילים"
              onPress={() => setStatusFilter("active")}
              style={styles.statusCol}
            >
              <Text
                style={[styles.statusNum, { color: theme.primary }]}
                maxFontSizeMultiplier={1.3}
              >
                {statusStats.active}
              </Text>
              <Text style={[styles.statusLabel, { color: theme.textMuted }]}>פעילים</Text>
            </PressableScale>

            <PressableScale
              haptic
              scaleTo={0.93}
              accessibilityRole="button"
              accessibilityLabel="נוצלו במלואם"
              onPress={() => setStatusFilter("used")}
              style={styles.statusCol}
            >
              <Text
                style={[styles.statusNum, { color: theme.primary }]}
                maxFontSizeMultiplier={1.3}
              >
                {statusStats.fullyUsed}
              </Text>
              <Text style={[styles.statusLabel, { color: theme.textMuted }]}>נוצלו במלואם</Text>
            </PressableScale>

            <PressableScale
              haptic
              scaleTo={0.93}
              accessibilityRole="button"
              accessibilityLabel="פגי תוקף"
              onPress={() => setStatusFilter("expired")}
              style={styles.statusCol}
            >
              <Text
                style={[styles.statusNum, { color: theme.danger }]}
                maxFontSizeMultiplier={1.3}
              >
                {statusStats.expired}
              </Text>
              <Text style={[styles.statusLabel, { color: theme.textMuted }]}>פגי תוקף</Text>
            </PressableScale>
          </View>
        </View>

        {/* Top Companies Breakdown */}
        <PressableScale
          haptic
          accessibilityRole="button"
          accessibilityLabel="פתיחת קופונים שמכרתי"
          onPress={() => router.push("/sold-coupons")}
          style={[styles.sectionCard, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}
        >
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: theme.text }]}>מכירת קופונים</Text>
            <TrendingUp size={18} color={theme.success} />
          </View>
          <View style={styles.saleHero}>
            <Text style={[styles.saleHeroLabel, { color: theme.textMuted }]}>
              רווח מ־{saleStats.count} {saleStats.count === 1 ? "מכירה" : "מכירות"}
            </Text>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.6}
              maxFontSizeMultiplier={1.3}
              style={[styles.saleHeroValue, { color: saleStats.profit >= 0 ? theme.success : theme.danger }]}
            >
              {formatIlsCompact(saleStats.profit)}
            </Text>
          </View>
          <View style={[styles.saleSubRow, { borderTopColor: theme.divider }]}>
            {[
              { label: "הכנסות", value: formatIlsCompact(saleStats.revenue) },
              { label: "שווי מקורי", value: formatIlsCompact(saleStats.faceValue) },
            ].map((cell) => (
              <View key={cell.label} style={styles.saleSubCol}>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.6}
                  maxFontSizeMultiplier={1.3}
                  style={[styles.saleSubValue, { color: theme.text }]}
                >
                  {cell.value}
                </Text>
                <Text style={[styles.statusLabel, { color: theme.textMuted }]}>{cell.label}</Text>
              </View>
            ))}
          </View>
        </PressableScale>

        {/* Top Companies Breakdown */}
        <View
          style={[
            styles.sectionCard,
            {
              backgroundColor: theme.card,
              borderColor: theme.cardBorder,
            },
          ]}
        >
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: theme.text }]}>
              החברות המובילות בארנק
            </Text>
          </View>
          <CompanySavingsBreakdown coupons={coupons} />
        </View>
      </ScrollView>

      <KpiDrilldownModal
        visible={activeKpi !== null}
        onClose={() => setActiveKpi(null)}
        config={activeKpi}
        coupons={coupons}
        onOpenCoupon={handleOpenCoupon}
        expandedYear={expandedYear}
        onExpandedYearChange={setExpandedYear}
        selectedMonth={selectedMonth}
        onSelectedMonthChange={setSelectedMonth}
      />

      <StatusDrilldownModal
        visible={statusFilter !== null}
        onClose={() => setStatusFilter(null)}
        filter={statusFilter}
        coupons={coupons}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  barsRow: {
    flexDirection: "row-reverse",
    alignItems: "flex-end",
    gap: 10,
    height: 150,
    marginTop: 16,
  },
  barCol: {
    flex: 1,
    height: "100%",
    justifyContent: "flex-end",
    alignItems: "center",
    gap: 6,
  },
  barTrack: {
    flex: 1,
    width: "100%",
    maxWidth: 34,
    justifyContent: "flex-end",
  },
  bar: {
    width: "100%",
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
  },
  barLabel: {
    fontSize: 11,
  },
  monthReadout: {
    fontFamily: fonts.bodyBold,
    fontSize: 14,
    lineHeight: 21,
    textAlign: "center",
    writingDirection: "rtl",
    marginTop: 14,
  },
  titleRow: {
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 16,
    marginBottom: 12,
  },
  pageTitle: {
    fontFamily: fonts.display,
    fontSize: 24,
    fontWeight: "800",
    textAlign: "right",
  },
  safeArea: {
    flex: 1,
  },
  container: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    paddingBottom: 120,
  },
  kpiGrid: {
    flexDirection: "row-reverse",
    flexWrap: "wrap",
    gap: KPI_GAP,
    marginBottom: 14,
  },
  mascotStory: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 12,
    borderWidth: 1,
    borderRadius: radii.cardLg,
    padding: 12,
    marginBottom: 14,
    ...shadows.card,
  },
  mascotStoryLink: { fontFamily: fonts.bodyBold, fontSize: 13, textAlign: "right", writingDirection: "rtl", marginTop: 4 },
  mascotStoryCopy: { flex: 1, alignItems: "flex-end" },
  mascotStoryTitle: {
    fontFamily: fonts.bodyBold,
    fontSize: 16,
    fontWeight: "800",
    textAlign: "right",
  },
  mascotStoryText: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 19,
    textAlign: "right",
    marginTop: 3,
  },
  kpiCard: {
    padding: 16,
    borderRadius: radii.card,
    borderWidth: 1,
    alignItems: "flex-end",
    ...shadows.card,
  },
  kpiHeader: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 6,
    marginBottom: 6,
  },
  kpiLabel: {
    fontFamily: fonts.bodyMedium,
    fontSize: 12.5,
    fontWeight: "600",
  },
  kpiValue: {
    fontFamily: fonts.display,
    fontSize: 21,
    fontWeight: "800",
    marginTop: 6,
  },
  giftRow: {
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: radii.card,
    borderWidth: 1,
  },
  giftLabel: { fontFamily: fonts.body, fontSize: 13, flexShrink: 1, textAlign: "right" },
  giftValue: { fontFamily: fonts.display, fontSize: 17, fontWeight: "800" },
  sectionCard: {
    borderRadius: radii.cardLg,
    padding: 20,
    borderWidth: 1,
    marginBottom: 16,
    ...shadows.card,
  },
  sectionHeader: {
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
  },
  sectionTitle: {
    fontFamily: fonts.display,
    fontSize: 16,
    fontWeight: "800",
  },
  statusDistributionRow: {
    flexDirection: "row-reverse",
    justifyContent: "space-around",
    paddingVertical: 8,
  },
  saleHero: {
    alignItems: "flex-end",
    paddingBottom: 14,
  },
  saleHeroLabel: {
    fontFamily: fonts.bodyMedium,
    fontSize: 13,
    fontWeight: "600",
    marginBottom: 4,
  },
  saleHeroValue: {
    fontFamily: fonts.display,
    fontSize: 30,
    fontWeight: "900",
  },
  saleSubRow: {
    flexDirection: "row-reverse",
    borderTopWidth: 1,
    paddingTop: 14,
  },
  saleSubCol: {
    flex: 1,
    alignItems: "center",
    gap: 3,
  },
  saleSubValue: {
    fontFamily: fonts.display,
    fontSize: 18,
    fontWeight: "800",
  },
  statusCol: {
    alignItems: "center",
  },
  statusNum: {
    fontFamily: fonts.display,
    fontSize: 22,
    fontWeight: "900",
    marginBottom: 2,
  },
  statusLabel: {
    fontSize: 12,
    fontWeight: "600",
  },
});
