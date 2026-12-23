import React, { useMemo, useState } from "react";
import { View, StyleSheet } from 'react-native';
import { useLastNonNull } from "@/hooks/useLastNonNull";
import { useRouter } from "expo-router";
import { Modal } from "@/components/ui/Modal";
import { DecryptedCoupon } from "@/hooks/useCoupons";
import { couponRemainingValue, isCouponExpired, isCouponUsed } from "@/lib/couponTotals";
import { useAppTheme } from "@/contexts/ThemeContext";
import { fonts, radii } from "@/lib/theme";
import { formatIls } from "@/lib/formatIls";
import { CouponCard } from "@/components/coupons/CouponCard";
import { QuickUsageModal } from "@/components/dashboard/QuickUsageModal";
import { couponRouteId } from "@/lib/entityId";
import { AppText as Text } from '@/components/AppText';

export type CouponStatusFilter = "active" | "used" | "expired";

type StatusDrilldownModalProps = {
  visible: boolean;
  onClose: () => void;
  filter: CouponStatusFilter | null;
  coupons: DecryptedCoupon[];
};

const STATUS_TITLES: Record<CouponStatusFilter, string> = {
  active: "קופונים פעילים",
  used: "נוצלו במלואם",
  expired: "פגי תוקף",
};

const STATUS_DESCRIPTIONS: Record<CouponStatusFilter, string> = {
  active: "קופונים שעדיין בתוקף ויש בהם יתרה שניתן לממש בחנויות ובאתרים.",
  used: "קופונים שניצלת את מלוא הסכום שלהם עד תום.",
  expired: "קופונים שעבר תאריך התוקף שלהם לפני שנוצלו במלואם.",
};

function filterCouponsByStatus(
  coupons: DecryptedCoupon[],
  filter: CouponStatusFilter
): DecryptedCoupon[] {
  return coupons.filter((coupon) => {
    const isUsed = isCouponUsed(coupon);
    const isExpired = isCouponExpired(coupon);

    if (filter === "used") return isUsed;
    if (filter === "expired") return !isUsed && isExpired;
    return !isUsed && !isExpired;
  });
}

export function StatusDrilldownModal({
  visible,
  onClose,
  filter: liveFilter,
  coupons,
}: StatusDrilldownModalProps) {
  const { theme } = useAppTheme();
  const router = useRouter();
  const filter = useLastNonNull(liveFilter);
  const [usageCoupon, setUsageCoupon] = useState<DecryptedCoupon | null>(null);

  const filtered = useMemo(
    () => (filter ? filterCouponsByStatus(coupons, filter) : []),
    [coupons, filter]
  );

  const total = useMemo(
    () =>
      filtered.reduce(
        (sum, coupon) => sum + Math.max(0, couponRemainingValue(coupon)),
        0
      ),
    [filtered]
  );

  return (
    <Modal
      visible={visible}
      onClose={onClose}
      title={filter ? STATUS_TITLES[filter] : "פירוט קופונים"}
      subtitle={`${filtered.length} קופונים`}
    >
      <View style={styles.container}>
        {filter && STATUS_DESCRIPTIONS[filter] ? (
          <View
            style={[
              styles.explainerBox,
              { backgroundColor: theme.surfaceAlt, borderColor: theme.border },
            ]}
          >
            <Text style={[styles.explainerText, { color: theme.textSubtle }]}>
              {STATUS_DESCRIPTIONS[filter]}
            </Text>
          </View>
        ) : null}

        <View
          style={[
            styles.totalBox,
            { backgroundColor: theme.surfaceAlt, borderColor: theme.border },
          ]}
        >
          <Text style={[styles.totalLabel, { color: theme.textMuted }]}>יתרה כוללת</Text>
          <Text
            style={[styles.totalValue, { color: theme.primary }]}
            maxFontSizeMultiplier={1.3}
          >
            {formatIls(total)}
          </Text>
        </View>

        {filtered.length === 0 ? (
          <Text style={[styles.emptyText, { color: theme.textMuted }]}>
            אין קופונים בקטגוריה זו.
          </Text>
        ) : (
          filtered.map((coupon) => (
            <CouponCard
              key={coupon.id}
              coupon={coupon}
              onPress={() => {
                onClose();
                router.push(`/coupons/${couponRouteId(coupon)}`);
              }}
              onReportUsage={() => setUsageCoupon(coupon)}
              onEdit={() => {
                onClose();
                router.push({ pathname: "/coupons/edit", params: { couponId: couponRouteId(coupon) } });
              }}
            />
          ))
        )}
      </View>

      <QuickUsageModal
        visible={Boolean(usageCoupon)}
        onClose={() => setUsageCoupon(null)}
        coupons={coupons}
        preselectedCoupon={usageCoupon}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingVertical: 4,
  },
  explainerBox: {
    borderRadius: radii.card,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 14,
    marginBottom: 12,
  },
  explainerText: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
    textAlign: "right",
  },
  totalBox: {
    borderRadius: radii.card,
    borderWidth: 1,
    padding: 16,
    alignItems: "flex-end",
    marginBottom: 16,
  },
  totalLabel: {
    fontSize: 12,
    fontWeight: "600",
    marginBottom: 4,
  },
  totalValue: {
    fontFamily: fonts.display,
    fontSize: 24,
    fontWeight: "900",
  },
  emptyText: {
    textAlign: "center",
    fontSize: 13,
    marginVertical: 16,
  },
});
