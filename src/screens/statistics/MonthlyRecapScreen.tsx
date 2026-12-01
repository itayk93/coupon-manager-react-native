import React, { useMemo } from "react";
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { AlertCircle, ChevronLeft, Play } from "lucide-react-native";
import { Header } from "@/components/ui/Header";
import { Kuponi } from "@/components/ui/Kuponi";
import { SpeechBubble, SPEECH_TAIL_CLEARANCE } from "@/components/ui/SpeechBubble";
import { KuponiLoading } from "@/components/ui/KuponiLoading";
import { IlsAmount } from "@/components/ui/IlsAmount";
import { pushMonthlyOpening } from "@/components/recap/MonthlyOpeningModal";
import { useCoupons } from "@/hooks/useCoupons";
import { useMonthlyBreakdown } from "@/hooks/useCouponUsage";
import { useAppTheme } from "@/contexts/ThemeContext";
import { israelYearMonth, parseYearMonth, previousYearMonth } from "@/lib/israelTime";
import { monthlyRecap } from "@/lib/monthlyRecap";
import { formatIls } from "@/lib/formatIls";
import { fonts, radii } from "@/lib/theme";

/**
 * The month, in Kuponi's words.
 *
 * Accepts an optional `?month=YYYY-MM` query parameter (used by the 1st-of-month
 * widget, notifications, and the monthly history screen). Defaults to the
 * current Israel calendar month.
 */
export function MonthlyRecapScreen() {
  const router = useRouter();
  const { month } = useLocalSearchParams<{ month?: string }>();
  const { theme } = useAppTheme();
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
      ? `חודש נקי ב${recap.shortLabel}. שום דבר לא פג בלי שנוצל.`
      : recap.isCurrentMonth
        ? "החודש עוד בתחילתו, ושום דבר לא פג."
        : `חודש שקט ב${recap.shortLabel}, ושום דבר לא פג.`
    : recap.lostCount === 1
      ? `קופון אחד פג ב${recap.shortLabel} עם יתרה עליו.`
      : `${recap.lostCount} קופונים פגו ב${recap.shortLabel} עם יתרה עליהם.`;

  return (
    <SafeAreaView edges={[]} style={[styles.safe, { backgroundColor: theme.background }]}>
      <Header title={recap.isCurrentMonth ? "החודש שלי" : recap.label} showBack onBack={() => router.back()} />
      {isLoading || breakdownLoading ? (
        <KuponiLoading title="מסכם לך את החודש" subtitle="עובר על מה שנוצל ומה שפג" />
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.hero}>
            <Kuponi state={recap.clean ? "cheering" : "concerned"} size="large" />
            <SpeechBubble tail="up" isHeading text={line} style={styles.bubble} />
          </View>

          <View style={[styles.figure, { backgroundColor: theme.successBg, borderColor: theme.successBg }]}>
            <Text style={[styles.figureLabel, { color: theme.successText }]}>חסכת ב{recap.label}</Text>
            <IlsAmount
              value={Math.round(recap.saved)}
              animate
              countFromZero
              style={[styles.figureValue, { color: theme.successText }]}
              currencyStyle={styles.figureCurrency}
            />
            <Text style={[styles.figureFoot, { color: theme.successText }]}>
              {recap.previousSaved === 0 && recap.saved === 0
                ? `אין עדיין מה להשוות ל${prevLabel}`
                : recap.delta > 0
                  ? `${formatIls(Math.round(recap.delta))} יותר מ${prevLabel}`
                  : recap.delta < 0
                    ? `${formatIls(Math.round(-recap.delta))} פחות מ${prevLabel}`
                    : `בדיוק כמו ${prevLabel}`}
            </Text>
          </View>

          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => pushMonthlyOpening(recap)}
            accessibilityRole="button"
            style={[styles.replayBtn, { backgroundColor: theme.primary }]}
          >
            <Play size={16} color="#ffffff" />
            <Text style={styles.replayBtnText}>צפה שוב באנימציה</Text>
          </TouchableOpacity>

          {recap.giftsUsed > 0 && (
            <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}>
              <Text style={[styles.cardTitle, { color: theme.text }]}>מתנות והטבות</Text>
              <Text style={[styles.cardText, { color: theme.textMuted }]}>
                קיבלת ושימשת ב-{formatIls(Math.round(recap.giftsUsed))} מקופונים בעלות 0.
              </Text>
            </View>
          )}

          {(recap.topCompany || recap.oneTimeCount > 0 || recap.rescuedCount > 0) && (
            <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}>
              <Text style={[styles.cardTitle, { color: theme.text }]}>נקודות שיא</Text>
              {recap.topCompany && recap.topCompanySaved > 0 && (
                <Text style={[styles.cardText, { color: theme.textMuted }]}>
                  החברה המובילה: {recap.topCompany} ({formatIls(Math.round(recap.topCompanySaved))} חיסכון)
                </Text>
              )}
              {recap.oneTimeCount > 0 && (
                <Text style={[styles.cardText, { color: theme.textMuted }]}>
                  מומשו החודש: {recap.oneTimeCount} קופונים חד-פעמיים
                </Text>
              )}
              {recap.rescuedCount > 0 && (
                <Text style={[styles.cardText, { color: theme.textMuted }]}>
                  הוצלו רגע לפני התאריך: {recap.rescuedCount} קופונים
                </Text>
              )}
            </View>
          )}

          {recap.missingCostCount > 0 && (
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => router.push("/(tabs)/coupons")}
              accessibilityRole="button"
              style={[styles.card, { backgroundColor: theme.warningBg, borderColor: theme.warning }]}
            >
              <View style={styles.warnHeader}>
                <AlertCircle size={16} color={theme.warningText} />
                <Text style={[styles.cardTitle, { color: theme.warningText }]}>
                  {recap.missingCostCount} קופונים שנוצלו בלי עלות
                </Text>
              </View>
              <Text style={[styles.cardText, { color: theme.warningText }]}>
                נוצלו {formatIls(Math.round(recap.missingCostValue))} מקופונים ללא עלות מוזנת. הוסף עלות כדי לספור אותם בחיסכון.
              </Text>
            </TouchableOpacity>
          )}

          {recap.clean ? (
            <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}>
              <Text style={[styles.cardTitle, { color: theme.text }]}>אפס בזבוז</Text>
              <Text style={[styles.cardText, { color: theme.textMuted }]}>
                אף קופון לא הגיע לתאריך שלו עם כסף עליו. זה בדיוק מה שאני שומר עליו.
              </Text>
            </View>
          ) : (
            <View style={[styles.card, { backgroundColor: theme.dangerBg, borderColor: theme.dangerBorder }]}>
              <Text style={[styles.cardTitle, { color: theme.dangerText }]}>
                {formatIls(Math.round(recap.lostValue))} פגו בלי שנוצלו
              </Text>
              <Text style={[styles.cardText, { color: theme.dangerText }]}>
                אין מה לעשות עם אלה עכשיו. אפשר לוודא שזה לא יקרה שוב לקופונים שעוד בארנק.
              </Text>
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => router.push("/at-risk")}
                accessibilityRole="button"
                style={styles.cardLink}
              >
                <ChevronLeft size={15} color={theme.dangerText} />
                <Text style={[styles.cardLinkText, { color: theme.dangerText }]}>מה בסכנה עכשיו</Text>
              </TouchableOpacity>
            </View>
          )}

          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => router.push("/monthly-recaps")}
            accessibilityRole="button"
            style={[styles.card, styles.cardRow, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}
          >
            <ChevronLeft size={16} color={theme.textSubtle} />
            <Text style={[styles.cardTitle, styles.cardRowTitle, { color: theme.text }]}>לכל הסיכומים החודשיים</Text>
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => router.push("/milestones")}
            accessibilityRole="button"
            style={[styles.card, styles.cardRow, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}
          >
            <ChevronLeft size={16} color={theme.textSubtle} />
            <Text style={[styles.cardTitle, styles.cardRowTitle, { color: theme.text }]}>אבני הדרך שלי</Text>
          </TouchableOpacity>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { padding: 16, paddingBottom: 40, gap: 14 },
  hero: { alignItems: "center", gap: SPEECH_TAIL_CLEARANCE },
  bubble: { maxWidth: 300 },
  figure: { alignItems: "center", gap: 2, paddingVertical: 20, borderRadius: radii.card, borderWidth: 1 },
  figureLabel: { fontFamily: fonts.bodyBold, fontSize: 14, textAlign: "center", writingDirection: "rtl" },
  figureValue: { fontFamily: fonts.display, fontSize: 42, fontWeight: "800", textAlign: "center" },
  figureCurrency: { fontSize: 24 },
  figureFoot: { fontFamily: fonts.body, fontSize: 13, textAlign: "center", writingDirection: "rtl", marginTop: 4 },
  replayBtn: {
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 12,
    borderRadius: radii.card,
  },
  replayBtnText: { fontFamily: fonts.bodyBold, fontSize: 15, color: "#ffffff" },
  card: { borderWidth: 1, borderRadius: radii.card, padding: 14, gap: 6 },
  cardRow: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between" },
  cardRowTitle: { flex: 1 },
  cardTitle: { fontFamily: fonts.bodyBold, fontSize: 15, textAlign: "right", writingDirection: "rtl" },
  cardText: { fontFamily: fonts.body, fontSize: 13, lineHeight: 20, textAlign: "right", writingDirection: "rtl" },
  cardLink: { flexDirection: "row-reverse", alignItems: "center", gap: 5, paddingTop: 4 },
  cardLinkText: { fontFamily: fonts.bodyBold, fontSize: 13, writingDirection: "rtl" },
  warnHeader: { flexDirection: "row-reverse", alignItems: "center", gap: 6 },
});
