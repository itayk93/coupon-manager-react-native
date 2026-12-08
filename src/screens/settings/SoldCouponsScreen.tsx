import React from "react";
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from "react-native-safe-area-context";
import { Header } from "@/components/ui/Header";
import { useRouter } from "expo-router";
import { useContentStyle } from "@/hooks/useResponsive";
import { useAppTheme } from "@/contexts/ThemeContext";
import { useCouponSales } from "@/hooks/useCouponSales";
import { formatIls } from "@/lib/formatIls";
import { formatDateHebrew } from "@/lib/formatDate";
import { fonts, radii, shadows } from "@/lib/theme";
import { KuponiLoading } from "@/components/ui/KuponiLoading";
import { EmptyState } from "@/components/ui/EmptyState";
import { ShimmerLogo } from "@/components/coupons/ShimmerLogo";
import { getCompanyColor, getCompanyLogoSource, getContrastText } from "@/lib/companyLogos";
import { AppText as Text } from '@/components/AppText';

const statusLabel = { pending: "ממתינה", completed: "נמכר", declined: "נדחתה", cancelled: "בוטלה" } as const;

export function SoldCouponsScreen() {
  const contentStyle = useContentStyle("grid");
  const router = useRouter();
  const { theme } = useAppTheme();
  const { data: sales = [], isLoading } = useCouponSales();
  const completed = sales.filter((s) => s.status === "completed");
  const totalRevenue = completed.reduce((sum, s) => sum + s.sale_price, 0);
  const totalProfit = completed.reduce((sum, s) => sum + (s.sale_price - s.coupon_cost_snapshot), 0);
  return <SafeAreaView edges={[]} style={[styles.safe, { backgroundColor: theme.background }]}>
    <Header title="קופונים שמכרתי" showBack onBack={() => router.back()} />
    {isLoading ? <KuponiLoading title="טוען מכירות" subtitle="אוסף את כל מה שמכרת" /> : <ScrollView contentContainerStyle={[styles.content, contentStyle]}>
      {sales.length === 0 ? (
        <EmptyState
          title="עוד לא מכרת קופונים"
          subtitle="אחרי המכירה הראשונה יופיעו כאן המחיר, פרטי הקונה והרווח שלך."
        />
      ) : null}
      {completed.length > 0 ? (
        <View style={[styles.summary, shadows.card, { backgroundColor: theme.card }]}>
          <View style={styles.summaryItem}>
            <Text style={[styles.summaryValue, { color: theme.text }]}>{formatIls(totalRevenue)}</Text>
            <Text style={[styles.summaryLabel, { color: theme.textMuted }]}>סך מכירות</Text>
          </View>
          <View style={styles.summaryItem}>
            <Text style={[styles.summaryValue, { color: totalProfit >= 0 ? theme.success : theme.danger }]}>
              {formatIls(totalProfit)}
            </Text>
            <Text style={[styles.summaryLabel, { color: theme.textMuted }]}>רווח מצטבר</Text>
          </View>
          <View style={styles.summaryItem}>
            <Text style={[styles.summaryValue, { color: theme.text }]}>{completed.length}</Text>
            <Text style={[styles.summaryLabel, { color: theme.textMuted }]}>קופונים נמכרו</Text>
          </View>
        </View>
      ) : null}
      {sales.map((sale) => {
        const profit = sale.sale_price - sale.coupon_cost_snapshot;
        const brandColor = getCompanyColor(sale.company_snapshot);
        const brandTextColor = getContrastText(brandColor);
        const logoSource = getCompanyLogoSource(sale.company_snapshot);
        const statusBackground = brandTextColor === "#ffffff"
          ? "rgba(255,255,255,0.22)"
          : "rgba(0,0,0,0.12)";

        return (
          <View key={sale.id} style={[styles.card, shadows.card, { backgroundColor: theme.card }]}>
            <View style={[styles.brandHeader, { backgroundColor: brandColor }]}>
              <ShimmerLogo
                source={logoSource}
                size={56}
                style={[styles.logoFrame, { backgroundColor: theme.card }]}
                imageStyle={styles.logoImage}
                fallbackLabel={sale.company_snapshot}
                fallbackColor={brandColor}
              />
              <Text numberOfLines={1} style={[styles.company, { color: brandTextColor }]}>
                {sale.company_snapshot || "ללא חברה"}
              </Text>
              <View style={[styles.statusPill, { backgroundColor: statusBackground }]}>
                <Text style={[styles.status, { color: brandTextColor }]}>{statusLabel[sale.status]}</Text>
              </View>
            </View>

            <View style={styles.body}>
              <Text style={[styles.line, { color: theme.text }]}>מחיר מכירה: {formatIls(sale.sale_price)}</Text>
              <Text style={[styles.profit, { color: profit >= 0 ? theme.success : theme.danger }]}>רווח: {formatIls(profit)}</Text>
              <Text style={[styles.meta, { color: theme.textMuted }]}>שווי {formatIls(sale.coupon_value_snapshot)} · עלות {formatIls(sale.coupon_cost_snapshot)}</Text>
              {sale.buyer_name || sale.buyer_phone ? <Text style={[styles.meta, { color: theme.textMuted }]}>נמכר ל{[sale.buyer_name, sale.buyer_phone].filter(Boolean).join(" · ")}</Text> : null}
              {sale.buyer_email ? <Text style={[styles.meta, { color: theme.textMuted }]}>{sale.buyer_email}</Text> : null}
              <Text style={[styles.meta, { color: theme.textMuted }]}>{formatDateHebrew(sale.sold_at || sale.created_at)} · {sale.sale_type === "transfer" ? "העברה באפליקציה" : "סימון ידני"}</Text>
            </View>
          </View>
        );
      })}
    </ScrollView>}
  </SafeAreaView>;
}
const styles = StyleSheet.create({
  safe: { flex: 1 },
  summary: {
    borderRadius: radii.sheet,
    flexDirection: "row-reverse",
    paddingVertical: 14,
    paddingHorizontal: 8,
  },
  summaryItem: { flex: 1, alignItems: "center", gap: 2 },
  summaryValue: {
    fontFamily: fonts.display,
    fontSize: 20,
    fontWeight: "800",
  },
  summaryLabel: {
    fontFamily: fonts.body,
    fontSize: 12,
    textAlign: "center",
  },
  content: { padding: 16, paddingBottom: 120, gap: 20 },
  card: {
    borderRadius: radii.sheet,
    overflow: "hidden",
  },
  brandHeader: {
    height: 76,
    paddingHorizontal: 14,
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  logoFrame: {
    width: 56,
    height: 56,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    ...shadows.lifted,
  },
  logoImage: {
    width: "74%",
    height: "74%",
  },
  company: {
    flex: 1,
    fontFamily: fonts.display,
    fontSize: 18,
    fontWeight: "800",
    textAlign: "right",
  },
  statusPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radii.pill,
  },
  status: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
    fontWeight: "800",
  },
  body: {
    paddingTop: 16,
    paddingHorizontal: 18,
    paddingBottom: 18,
    gap: 6,
  },
  line: {
    fontFamily: fonts.bodyBold,
    fontSize: 15,
    textAlign: "right",
  },
  profit: {
    fontFamily: fonts.display,
    fontSize: 18,
    fontWeight: "800",
    textAlign: "right",
  },
  meta: {
    fontFamily: fonts.body,
    fontSize: 13,
    textAlign: "right",
  },
});
