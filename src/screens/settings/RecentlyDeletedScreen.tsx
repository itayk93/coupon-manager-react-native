import React from "react";
import { View, StyleSheet, ScrollView, Pressable } from 'react-native';
import { SafeAreaView } from "react-native-safe-area-context";
import { RotateCcw, Trash2, Sparkles, FileText } from "lucide-react-native";
import { useRouter } from "expo-router";
import { Header } from "@/components/ui/Header";
import { EmptyState } from "@/components/ui/EmptyState";
import {
  useDeletedCoupons,
  useRestoreCoupons,
  usePermanentDeleteCoupons,
  TRASH_RETENTION_DAYS,
  type DecryptedCoupon,
} from "@/hooks/useCoupons";
import { useAppTheme } from "@/contexts/ThemeContext";
import { useContentStyle } from "@/hooks/useResponsive";
import { ResponsiveGrid } from "@/components/layout/ResponsiveGrid";
import { notify } from "@/lib/notify";
import { fonts, radii } from "@/lib/theme";
import { formatIls } from "@/lib/formatIls";
import { couponRemainingValue } from "@/lib/couponTotals";
import { KuponiLoading } from "@/components/ui/KuponiLoading";
import { AppText as Text } from '@/components/AppText';

const DAY_MS = 1000 * 60 * 60 * 24;

function daysLeftInTrash(deletedAt: string | null | undefined): number {
  if (!deletedAt) return TRASH_RETENTION_DAYS;
  const elapsed = (Date.now() - new Date(deletedAt).getTime()) / DAY_MS;
  return Math.max(0, Math.ceil(TRASH_RETENTION_DAYS - elapsed));
}

/** Same masking the coupon picker uses: enough to tell two coupons apart. */
function maskedCode(code: string | null | undefined): string | null {
  const trimmed = (code || "").trim();
  if (!trimmed) return null;
  return trimmed.length <= 4 ? trimmed : `•••${trimmed.slice(-4)}`;
}

export function RecentlyDeletedScreen() {
  const router = useRouter();
  const { theme } = useAppTheme();
  const contentStyle = useContentStyle("grid");
  const { data: coupons = [], isLoading } = useDeletedCoupons();
  const restore = useRestoreCoupons();
  const purge = usePermanentDeleteCoupons();

  const handleRestore = (coupon: DecryptedCoupon) => {
    restore.mutate([coupon.id], {
      onSuccess: () => notify.success("הקופון חזר לארנק", `${coupon.company} שוב פעיל.`),
    });
  };

  const handlePurge = (coupon: DecryptedCoupon) => {
    notify.confirm(
      "למחוק לצמיתות?",
      `הקופון של ${coupon.company} יימחק לגמרי ולא ניתן יהיה לשחזר אותו.`,
      () => purge.mutate([coupon.id]),
      "מחיקה לצמיתות",
    );
  };

  return (
    <SafeAreaView edges={[]} style={[styles.screen, { backgroundColor: theme.background }]}>
      <Header
        title="נמחקו לאחרונה"
        showBack
        onBack={() => (router.canGoBack() ? router.back() : router.replace("/settings"))}
      />

      {isLoading ? (
        <KuponiLoading title="טוען קופונים שנמחקו" subtitle="בודק מה עדיין אפשר לשחזר" />
      ) : coupons.length === 0 ? (
        <ScrollView contentContainerStyle={[styles.content, contentStyle]}>
          <EmptyState
            icon={<Sparkles size={28} color={theme.primary} />}
            title="הפח ריק"
            subtitle={`קופונים שתמחקו יופיעו כאן ${TRASH_RETENTION_DAYS} ימים, ואפשר יהיה לשחזר אותם עד שהם נמחקים סופית.`}
          />
        </ScrollView>
      ) : (
        <ScrollView contentContainerStyle={[styles.content, contentStyle]}>
          <Text style={[styles.note, { color: theme.textMuted }]}>
            קופון שנמחק נשמר כאן {TRASH_RETENTION_DAYS} ימים ואז נמחק לצמיתות.
          </Text>

          <ResponsiveGrid minItemWidth={300} maxColumns={2} rowGap={12}>
            {coupons.map((coupon) => {
              const left = daysLeftInTrash(coupon.deleted_at);
              const remaining = couponRemainingValue(coupon);
              return (
                <View
                  key={coupon.id}
                  style={[styles.card, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}
                >
                  <View style={styles.cardHead}>
                    <Text style={[styles.company, { color: theme.text }]} numberOfLines={1}>
                      {coupon.company}
                    </Text>
                    <Text style={[styles.value, { color: theme.textMuted }]}>
                      {formatIls(remaining)}
                    </Text>
                  </View>

                  {maskedCode(coupon.code) ? (
                    <Text style={[styles.code, { color: theme.textMuted }]} numberOfLines={1}>
                      קוד קופון: {maskedCode(coupon.code)}
                    </Text>
                  ) : null}

                  <Text style={[styles.timeLeft, { color: left <= 3 ? theme.danger : theme.textMuted }]}>
                    {left === 0 ? "נמחק בקרוב" : `עוד ${left} ימים עד מחיקה סופית`}
                  </Text>

                  <View style={styles.actions}>
                    <Pressable
                      onPress={() => handleRestore(coupon)}
                      disabled={restore.isPending}
                      style={[styles.btn, { backgroundColor: theme.primary }]}
                    >
                      <RotateCcw size={16} color="#ffffff" />
                      <Text style={[styles.btnText, { color: "#ffffff" }]}>שחזור</Text>
                    </Pressable>

                    <Pressable
                      onPress={() => handlePurge(coupon)}
                      disabled={purge.isPending}
                      style={[styles.btn, { backgroundColor: theme.surfaceAlt }]}
                    >
                      <Trash2 size={16} color={theme.danger} />
                      <Text style={[styles.btnText, { color: theme.danger }]}>מחיקה לצמיתות</Text>
                    </Pressable>

                    <Pressable
                      onPress={() =>
                        router.push({ pathname: "/coupons/[id]", params: { id: String(coupon.id) } })
                      }
                      accessibilityRole="button"
                      accessibilityLabel={`פרטי הקופון של ${coupon.company}`}
                      style={[styles.btn, { backgroundColor: theme.surfaceAlt }]}
                    >
                      <FileText size={16} color={theme.primary} />
                      <Text style={[styles.btnText, { color: theme.primary }]}>פרטים</Text>
                    </Pressable>
                  </View>
                </View>
              );
            })}
          </ResponsiveGrid>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  content: { padding: 16, paddingBottom: 120, gap: 12 },
  note: { fontSize: 13, textAlign: "right", lineHeight: 19 },
  card: { borderRadius: radii.lg, borderWidth: 1, padding: 14, gap: 8 },
  cardHead: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between" },
  company: { fontFamily: fonts.display, fontSize: 15, fontWeight: "700", flex: 1, textAlign: "right" },
  value: { fontSize: 14, fontWeight: "600", marginRight: 8 },
  code: { fontSize: 12.5, textAlign: "right", fontVariant: ["tabular-nums"] },
  timeLeft: { fontSize: 12, textAlign: "right" },
  actions: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 10, marginTop: 4 },
  btn: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: radii.md,
  },
  btnText: { fontSize: 13, fontWeight: "700" },
});
