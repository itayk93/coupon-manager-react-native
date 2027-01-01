import React, { useEffect, useMemo, useRef } from "react";
import { Animated, Easing, ScrollView, StyleSheet, Pressable, View } from 'react-native';
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import { AlertCircle, ChevronLeft, Play } from "lucide-react-native";
import { Header } from "@/components/ui/Header";
import { Kuponi } from "@/components/ui/Kuponi";
import { KuponiLoading } from "@/components/ui/KuponiLoading";
import { IlsAmount } from "@/components/ui/IlsAmount";
import { pushMonthlyOpening } from "@/components/recap/MonthlyOpeningModal";
import { useCoupons } from "@/hooks/useCoupons";
import { useMonthlyBreakdown } from "@/hooks/useCouponUsage";
import { useAppTheme } from "@/contexts/ThemeContext";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { israelYearMonth, parseYearMonth, previousYearMonth } from "@/lib/israelTime";
import { monthlyRecap } from "@/lib/monthlyRecap";
import { formatIls } from "@/lib/formatIls";
import { getCompanyColor, getContrastText } from "@/lib/companyLogos";
import { fonts, radii, shadows } from "@/lib/theme";
import { rowStart } from "@/lib/rtl";
import { AppText as Text } from '@/components/AppText';

/**
 * The month, as an edition rather than a dashboard.
 *
 * The old screen gave every element the same weight — mascot, figure, cards and
 * links all sat at the same volume, so nothing landed. This one has a reading
 * order: the figure owns the screen, the two numbers that explain it sit under
 * it as a pair, the month's brand gets its own colour, and the rest is quiet.
 *
 * Motion is one reveal, finished in about 1.2 seconds: glow, headline, figure,
 * mascot, then the highlights 70ms apart. Nothing bounces, nothing scales from
 * zero, and the header and tab bar never move. Reduced motion shows the end
 * state immediately.
 */
function useEnter(reduceMotion: boolean, delay: number, distance = 8) {
  const value = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current;

  useEffect(() => {
    if (reduceMotion) {
      value.setValue(1);
      return;
    }
    Animated.timing(value, {
      toValue: 1,
      duration: 520,
      delay,
      easing: Easing.bezier(0.22, 1, 0.36, 1),
      useNativeDriver: true,
    }).start();
  }, [value, reduceMotion, delay]);

  return {
    opacity: value,
    transform: [{ translateY: value.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] }) }],
  };
}

/** 8-digit hex with alpha, for tints of a brand colour. */
function withAlpha(hex: string, alpha: string): string {
  return /^#[0-9a-f]{6}$/i.test(hex) ? `${hex}${alpha}` : hex;
}

export function MonthlyRecapScreen() {
  const router = useRouter();
  const { month } = useLocalSearchParams<{ month?: string }>();
  const { theme } = useAppTheme();
  const reduceMotion = useReduceMotion();
  const { data: coupons = [], isLoading } = useCoupons();
  const { data: breakdown = {}, isLoading: breakdownLoading } = useMonthlyBreakdown(coupons);

  const targetYm = useMemo(() => {
    if (typeof month === "string" && parseYearMonth(month)) return month;
    return israelYearMonth();
  }, [month]);

  const prevLabel = useMemo(() => {
    const prev = previousYearMonth(targetYm);
    return monthlyRecap([], {}, new Date(), prev).shortLabel;
  }, [targetYm]);

  const recap = useMemo(
    () => monthlyRecap(coupons, breakdown, new Date(), targetYm),
    [coupons, breakdown, targetYm]
  );

  const line = recap.clean
    ? recap.saved > 0
      ? `חודש נקי ב${recap.shortLabel}. שום דבר לא פג בלי שנוצל`
      : recap.isCurrentMonth
        ? "החודש עוד בתחילתו, ושום דבר לא פג"
        : `חודש שקט ב${recap.shortLabel}, ושום דבר לא פג`
    : recap.lostCount === 1
      ? `קופון אחד פג ב${recap.shortLabel} עם יתרה עליו`
      : `${recap.lostCount} קופונים פגו ב${recap.shortLabel} עם יתרה עליהם`;

  const comparison =
    recap.previousSaved === 0 && recap.saved === 0
      ? `אין עדיין מה להשוות ל${prevLabel}`
      : recap.delta > 0
        ? `${formatIls(Math.round(recap.delta))} יותר מ${prevLabel}`
        : recap.delta < 0
          ? `${formatIls(Math.round(-recap.delta))} פחות מ${prevLabel}`
          : `בדיוק כמו ${prevLabel}`;

  const brand = recap.topCompany ? getCompanyColor(recap.topCompany) : theme.primary;
  const brandInk = getContrastText(brand);

  const glow = useEnter(reduceMotion, 0, 0);
  const headline = useEnter(reduceMotion, 40, 6);
  const figure = useEnter(reduceMotion, 60, 10);
  const mascot = useEnter(reduceMotion, 140, 12);
  const note = useEnter(reduceMotion, 220, 6);
  const gifts = useEnter(reduceMotion, 260, 8);
  const kept = useEnter(reduceMotion, 330, 8);
  const brandCard = useEnter(reduceMotion, 400, 8);
  const rest = useEnter(reduceMotion, 500, 6);

  return (
    <SafeAreaView edges={[]} style={[styles.safe, { backgroundColor: theme.background }]}>
      <Header title={recap.isCurrentMonth ? "החודש שלי" : recap.label} showBack onBack={() => router.back()} />
      {isLoading || breakdownLoading ? (
        <KuponiLoading title="מסכם לך את החודש" subtitle="עובר על מה שנוצל ומה שפג" />
      ) : (
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <Animated.View style={[styles.hero, { borderColor: theme.cardBorder }, glow]}>
            <LinearGradient
              colors={[theme.primaryTint, theme.background]}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
            {/* Two soft rings stand in for the atmosphere the flat page lacked. */}
            <View style={[styles.ring, styles.ringLarge, { borderColor: withAlpha(theme.primary, "1f") }]} />
            <View style={[styles.ring, styles.ringSmall, { borderColor: withAlpha(theme.primary, "14") }]} />

            <Animated.View style={[styles.heroText, headline]}>
              <Text style={[styles.kicker, { color: theme.textMuted }]}>{recap.label}</Text>
              <Text style={[styles.heroLabel, { color: theme.text }]}>חסכת החודש</Text>
            </Animated.View>

            <Animated.View style={figure}>
              <IlsAmount
                value={Math.round(recap.saved)}
                animate
                countFromZero
                style={[styles.heroFigure, { color: theme.primary }]}
                currencyStyle={styles.heroCurrency}
              />
            </Animated.View>

            <Animated.View style={[styles.heroFoot, note]}>
              <Text style={[styles.heroNote, { color: theme.textMuted }]}>{comparison}</Text>
              <Text style={[styles.heroLine, { color: theme.textSecondary }]}>{line}</Text>
            </Animated.View>

            <Animated.View style={[styles.mascotSlot, mascot]} pointerEvents="none">
              <Kuponi state={recap.clean ? "cheering" : "concerned"} size={104} reduceMotion={reduceMotion} />
            </Animated.View>
          </Animated.View>

          <View style={styles.pair}>
            <Animated.View
              style={[
                styles.highlight,
                styles.highlightWide,
                { backgroundColor: theme.card, borderColor: theme.cardBorder },
                gifts,
              ]}
            >
              <Text style={[styles.highlightLabel, { color: theme.textMuted }]}>מתנות שמימשת</Text>
              <Text style={[styles.highlightValue, { color: theme.text }]}>
                {formatIls(Math.round(recap.giftsUsed))}
              </Text>
              <Text style={[styles.highlightNote, { color: theme.textSubtle }]}>שווי הטבות שקיבלת בחינם</Text>
            </Animated.View>

            <Animated.View
              style={[
                styles.highlight,
                { backgroundColor: recap.lostValue > 0 ? theme.dangerBg : theme.card, borderColor: theme.cardBorder },
                kept,
              ]}
            >
              <Text style={[styles.highlightLabel, { color: recap.lostValue > 0 ? theme.dangerText : theme.textMuted }]}>
                לא נשאר מאחור
              </Text>
              <Text style={[styles.highlightValue, { color: recap.lostValue > 0 ? theme.dangerText : theme.successText }]}>
                {formatIls(Math.round(recap.lostValue))}
              </Text>
              <Text style={[styles.highlightNote, { color: theme.textSubtle }]}>
                {recap.lostValue > 0 ? "שווי שפג בתוקף" : "שום דבר לא פג"}
              </Text>
            </Animated.View>
          </View>

          {recap.topCompany && recap.topCompanySaved > 0 ? (
            <Animated.View
              style={[
                styles.brandCard,
                { backgroundColor: withAlpha(brand, "14"), borderColor: withAlpha(brand, "33") },
                brandCard,
              ]}
            >
              <View style={styles.brandTop}>
                <Text style={[styles.brandKicker, { color: brand }]}>המותג של החודש</Text>
                <View style={[styles.brandDot, { backgroundColor: brand }]} />
              </View>
              <Text style={[styles.brandName, { color: brandInk === "#ffffff" ? brand : theme.text }]}>
                {recap.topCompany}
              </Text>
              <Text style={[styles.brandNote, { color: theme.textMuted }]}>
                כאן חסכת הכי הרבה · {formatIls(Math.round(recap.topCompanySaved))}
              </Text>
            </Animated.View>
          ) : null}

          <Animated.View style={rest}>
            <Pressable
              onPress={() => pushMonthlyOpening(recap)}
              accessibilityRole="button"
              style={[styles.replayBtn, { borderColor: withAlpha(theme.primary, "3d") }]}
            >
              <Play size={15} color={theme.primary} />
              <Text style={[styles.replayText, { color: theme.primary }]}>לראות את החודש מחדש</Text>
            </Pressable>

            {recap.oneTimeCount > 0 || recap.rescuedCount > 0 ? (
              <View style={[styles.row, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}>
                {recap.oneTimeCount > 0 ? (
                  <View style={styles.rowCell}>
                    <Text style={[styles.rowValue, { color: theme.text }]}>{recap.oneTimeCount}</Text>
                    <Text style={[styles.rowNote, { color: theme.textMuted }]}>קופונים חד-פעמיים</Text>
                  </View>
                ) : null}
                {recap.rescuedCount > 0 ? (
                  <View style={styles.rowCell}>
                    <Text style={[styles.rowValue, { color: theme.text }]}>{recap.rescuedCount}</Text>
                    <Text style={[styles.rowNote, { color: theme.textMuted }]}>ניצלת רגע לפני שפג</Text>
                  </View>
                ) : null}
              </View>
            ) : null}

            {recap.missingCostCount > 0 ? (
              <Pressable
                onPress={() => router.push("/(tabs)/coupons")}
                accessibilityRole="button"
                style={[styles.row, styles.rowPressable, { backgroundColor: theme.warningBg, borderColor: theme.warning }]}
              >
                <View style={styles.rowHeader}>
                  <AlertCircle size={15} color={theme.warningText} />
                  <Text style={[styles.rowTitle, { color: theme.warningText }]}>
                    {recap.missingCostCount} קופונים בלי עלות מוזנת
                  </Text>
                </View>
                <Text style={[styles.rowBody, { color: theme.warningText }]}>
                  {formatIls(Math.round(recap.missingCostValue))} שנוצלו ולא נספרים בחיסכון עד שתזין עלות
                </Text>
              </Pressable>
            ) : null}

            {!recap.clean && recap.lostValue > 0 ? (
              <Pressable
                onPress={() => router.push("/at-risk")}
                accessibilityRole="button"
                style={[styles.row, styles.rowPressable, { backgroundColor: theme.dangerBg, borderColor: theme.dangerBorder }]}
              >
                <View style={styles.rowHeader}>
                  <Text style={[styles.rowTitle, { color: theme.dangerText }]}>
                    {formatIls(Math.round(recap.lostValue))} פגו בלי שנוצלו
                  </Text>
                  <ChevronLeft size={15} color={theme.dangerText} />
                </View>
                <Text style={[styles.rowBody, { color: theme.dangerText }]}>
                  אלה אבודים. מה שעוד בארנק אפשר עוד להציל
                </Text>
              </Pressable>
            ) : null}

            <Pressable
              onPress={() => router.push("/monthly-recaps")}
              accessibilityRole="button"
              style={[styles.link, { borderColor: theme.cardBorder, backgroundColor: theme.card }]}
            >
              <ChevronLeft size={16} color={theme.textSubtle} />
              <Text style={[styles.linkText, { color: theme.text }]}>כל הסיכומים החודשיים</Text>
            </Pressable>

            <Pressable
              onPress={() => router.push("/milestones")}
              accessibilityRole="button"
              style={[styles.link, { borderColor: theme.cardBorder, backgroundColor: theme.card }]}
            >
              <ChevronLeft size={16} color={theme.textSubtle} />
              <Text style={[styles.linkText, { color: theme.text }]}>אבני הדרך שלי</Text>
            </Pressable>
          </Animated.View>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 120, gap: 14 },

  hero: {
    borderRadius: radii.sheet,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    paddingTop: 22,
    paddingHorizontal: 20,
    paddingBottom: 84,
    minHeight: 300,
    alignItems: "center",
    ...shadows.card,
  },
  ring: { position: "absolute", borderRadius: 999, borderWidth: 1 },
  ringLarge: { width: 320, height: 320, top: -120, left: -90 },
  ringSmall: { width: 190, height: 190, bottom: -70, right: -50 },
  heroText: { alignItems: "center", gap: 2 },
  kicker: { fontFamily: fonts.bodyMedium, fontSize: 13, writingDirection: "rtl" },
  heroLabel: { fontFamily: fonts.bodyBold, fontSize: 17, fontWeight: "700", writingDirection: "rtl" },
  heroFigure: { fontFamily: fonts.display, fontSize: 76, fontWeight: "800", textAlign: "center" },
  heroCurrency: { fontSize: 34 },
  heroFoot: { alignItems: "center", gap: 6, paddingHorizontal: 8, marginTop: 2 },
  heroNote: { fontFamily: fonts.bodyMedium, fontSize: 13, textAlign: "center", writingDirection: "rtl" },
  heroLine: { fontFamily: fonts.body, fontSize: 13.5, lineHeight: 19, textAlign: "center", writingDirection: "rtl" },
  mascotSlot: { position: "absolute", bottom: -6, right: 10 },

  pair: { flexDirection: rowStart, gap: 12 },
  highlight: {
    flex: 1,
    borderRadius: radii.hero,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 4,
    minHeight: 108,
    justifyContent: "center",
    ...shadows.card,
  },
  highlightWide: { flex: 1.2 },
  highlightLabel: { fontFamily: fonts.bodyMedium, fontSize: 12.5, writingDirection: "rtl" },
  highlightValue: { fontFamily: fonts.display, fontSize: 30, fontWeight: "800", fontVariant: ["tabular-nums"] },
  highlightNote: { fontFamily: fonts.body, fontSize: 11.5, lineHeight: 15, writingDirection: "rtl" },

  brandCard: {
    borderRadius: radii.sheet,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 16,
    gap: 4,
  },
  brandTop: { flexDirection: rowStart, alignItems: "center", gap: 8 },
  brandKicker: { fontFamily: fonts.bodyBold, fontSize: 12.5, fontWeight: "700", writingDirection: "rtl" },
  brandDot: { width: 8, height: 8, borderRadius: 4 },
  brandName: { fontFamily: fonts.display, fontSize: 26, fontWeight: "800", textAlign: "right", writingDirection: "rtl" },
  brandNote: { fontFamily: fonts.body, fontSize: 13, textAlign: "right", writingDirection: "rtl" },

  replayBtn: {
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 12,
    borderRadius: radii.pill,
    borderWidth: 1,
    marginBottom: 14,
  },
  replayText: { fontFamily: fonts.bodyBold, fontSize: 14.5, fontWeight: "700" },

  row: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.cardLg,
    padding: 14,
    gap: 6,
    marginBottom: 12,
    flexDirection: rowStart,
    alignItems: "center",
    justifyContent: "space-around",
  },
  rowPressable: { flexDirection: "column", alignItems: "stretch", gap: 5 },
  rowCell: { flex: 1, alignItems: "center", gap: 2 },
  rowValue: { fontFamily: fonts.display, fontSize: 24, fontWeight: "800", fontVariant: ["tabular-nums"] },
  rowNote: { fontFamily: fonts.body, fontSize: 12, textAlign: "center", writingDirection: "rtl" },
  rowHeader: { flexDirection: rowStart, alignItems: "center", gap: 6 },
  rowTitle: { fontFamily: fonts.bodyBold, fontSize: 14.5, fontWeight: "700", writingDirection: "rtl" },
  rowBody: { fontFamily: fonts.body, fontSize: 12.5, lineHeight: 18, textAlign: "right", writingDirection: "rtl" },

  link: {
    flexDirection: rowStart,
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.cardLg,
    paddingVertical: 14,
    paddingHorizontal: 14,
    marginBottom: 10,
  },
  linkText: { flex: 1, fontFamily: fonts.bodyBold, fontSize: 14.5, textAlign: "right", writingDirection: "rtl" },
});
