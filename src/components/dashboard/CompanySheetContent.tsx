import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { Check, Copy, ExternalLink, Pencil, ReceiptText, X } from "lucide-react-native";
import React from "react";
import { Animated, Image, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { QuickUsageModal } from "@/components/dashboard/QuickUsageModal";
import { CouponCodeBox } from "@/components/coupons/CouponCodeBox";
import { useAppTheme } from "@/contexts/ThemeContext";
import { useCouponViewTracking } from "@/hooks/useCouponViewTracking";
import { useCouponUsageStats } from "@/hooks/useCouponUsage";
import { DecryptedCoupon } from "@/hooks/useCoupons";
import { useHoldAction } from "@/hooks/useHoldAction";
import { logActivity } from "@/lib/activityLog";
import { getCompanyColor, getCompanyLogoSource, getContrastText } from "@/lib/companyLogos";
import { dashboardVisibleCoupons } from "@/lib/dashboardCouponOrder";
import { companyKey } from "@/lib/companyName";
import { isCouponExpired, isCouponUsed, couponRemainingValue, couponUsedValue } from "@/lib/couponTotals";
import { couponRouteId } from "@/lib/entityId";
import { formatDateShort, daysUntil } from "@/lib/formatDate";
import { formatIls } from "@/lib/formatIls";
import { fonts, radii } from "@/lib/theme";
import { getRedeemTarget, openRedeemTarget } from "@/lib/voucherRedeem";
import { AppText as Text } from '@/components/AppText';

/**
 * PILOT (formSheet): the CompanySheet's content, lifted out of its hand-rolled
 * Modal + PanResponder wrapper so the new `/company-sheet` route can present it
 * as a NATIVE form sheet (react-native-screens). The old modal CompanySheet is
 * untouched while the pilot runs; on acceptance the two converge on this file.
 * Duplication with CompanySheet.tsx is deliberate pilot scaffolding.
 */

type CouponRowProps = {
  coupon: DecryptedCoupon;
  onOpenCode: () => void;
  onReportUsage: () => void;
  children: React.ReactNode;
  style: any;
};

/**
 * One coupon line in the sheet. A tap enlarges the code; holding it opens the
 * usage report, the same shortcut the coupon cards have.
 */

/**
 * One coupon line in the sheet. A tap enlarges the code; holding it opens the
 * usage report, the same shortcut the coupon cards have.
 */
function CouponRow({ coupon, onOpenCode, onReportUsage, children, style }: CouponRowProps) {
  const usable = coupon.status !== "נוצל";
  const hold = useHoldAction({ onHold: onReportUsage, enabled: usable });

  const fill = hold.progress.interpolate({
    inputRange: [0, 1],
    outputRange: ["0%", "100%"],
  });

  return (
    <Pressable
      onPress={() => {
        if (hold.consumeHold()) return;
        onOpenCode();
      }}
      onPressIn={hold.handlers.onPressIn}
      onPressOut={hold.handlers.onPressOut}
      style={style}
    >
      <Animated.View style={[rowStyles.holdBar, { width: fill, pointerEvents: "none" }]} />
      {children}
    </Pressable>
  );
}

type CompanySheetContentProps = {
  company: string;
  coupons: DecryptedCoupon[];
  onClose: () => void;
};

export function CompanySheetContent({ company, coupons, onClose }: CompanySheetContentProps) {
  const { theme } = useAppTheme();
  const router = useRouter();
  const { markCompanyViewed, markCodeViewed } = useCouponViewTracking();

  const shown = company;
  const [openCode, setOpenCode] = React.useState<DecryptedCoupon | null>(null);
  const [copied, setCopied] = React.useState(false);

  // Opening a company is a tracked view - it feeds the automatic balance updater.
  React.useEffect(() => {
    if (company) void markCompanyViewed(company);
  }, [company, markCompanyViewed]);

  // EXACTLY the rows the old modal sheet showed: the dashboard's spendable,
  // usage-ordered coupon list re-filtered by company. Not the raw useCoupons()
  // order - see dashboardCouponOrder.
  const { data: usageStats } = useCouponUsageStats(coupons);
  const rows = React.useMemo(
    () =>
      dashboardVisibleCoupons(coupons, usageStats).filter(
        (c) => companyKey(c.company) === companyKey(shown)
      ),
    [coupons, usageStats, shown]
  );

  const total = rows.reduce(
    (sum, c) => sum + Math.max(0, couponRemainingValue(c)),
    0
  );

  const brand = getCompanyColor(shown || "");
  const headText = getContrastText(brand);
  const headTextSoft =
    headText === "#ffffff" ? "rgba(255,255,255,0.8)" : "rgba(31,41,55,0.7)";
  const [usageCoupon, setUsageCoupon] = React.useState<DecryptedCoupon | null>(null);

  const handleOpenCode = (coupon: DecryptedCoupon) => {
    setOpenCode(coupon);
    setCopied(false);
    void markCodeViewed(coupon.id);
    logActivity("view_coupon_code", { couponId: coupon.id });
  };

  // Copy straight from a row, without going through the enlarged-code overlay.
  const [copiedRowId, setCopiedRowId] = React.useState<number | null>(null);

  const copyRowCode = async (coupon: DecryptedCoupon, jumpToRedeem = false) => {
    if (!coupon.code) return;
    await Clipboard.setStringAsync(coupon.code);
    if (Platform.OS !== "web") {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }
    void markCodeViewed(coupon.id);
    logActivity("view_coupon_code", { couponId: coupon.id });
    setCopiedRowId(coupon.id);
    setTimeout(() => setCopiedRowId(null), 2000);
    // Wolt icon only: after copying, jump to Wolt's redeem-code screen.
    const redeem = jumpToRedeem ? getRedeemTarget(coupon.company) : null;
    if (redeem) void openRedeemTarget(redeem);
  };

  const handleCopy = async (jumpToRedeem = false) => {
    if (!openCode?.code) return;
    await Clipboard.setStringAsync(openCode.code);
    if (Platform.OS !== "web") {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
    const redeem = jumpToRedeem ? getRedeemTarget(openCode.company) : null;
    if (redeem) void openRedeemTarget(redeem);
  };

  // The sheet is a route now: dismiss it before pushing the next screen, so the
  // edit/detail screen is not stacked on top of the presented sheet.
  const handleEdit = (coupon: DecryptedCoupon) => {
    setOpenCode(null);
    router.dismiss();
    router.push({
      pathname: "/coupons/edit",
      params: { couponId: couponRouteId(coupon) },
    });
  };

  const handleOpenDetail = (coupon: DecryptedCoupon) => {
    setOpenCode(null);
    router.dismiss();
    router.push(`/coupons/${couponRouteId(coupon)}`);
  };

  const handleReportUsage = (coupon: DecryptedCoupon) => {
    setOpenCode(null);
    setUsageCoupon(coupon);
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.card }]}>
<View style={[styles.head, { backgroundColor: brand }]}>
            <Pressable onPress={onClose} style={styles.closeBtn} accessibilityLabel="סגירה">
              <X size={18} color={headText} />
            </Pressable>

            <View style={styles.headRow}>
              <View style={[styles.logoFrame, { backgroundColor: theme.card }]}>
                <Image
                  source={getCompanyLogoSource(shown || "")}
                  style={styles.logo}
                  resizeMode="contain"
                />
              </View>

              {/* Identity block: name on top, what the wallet holds under it.
                  The figure used to sit in its own tinted pill at the far end
                  of the row, which outweighed the name it belonged to. */}
              <View style={styles.headText}>
                <Text numberOfLines={1} style={[styles.headTitle, { color: headText }]}>
                  {shown}
                </Text>
                <View style={styles.headMeta}>
                  <Text
                    numberOfLines={1}
                    style={[styles.headAmount, { color: headText }]}
                    maxFontSizeMultiplier={1.3}
                  >
                    {formatIls(total)}
                  </Text>
                  <View style={[styles.headDot, { backgroundColor: headTextSoft }]} />
                  <Text
                    numberOfLines={1}
                    style={[styles.headCount, { color: headTextSoft }]}
                    maxFontSizeMultiplier={1.3}
                  >
                    {rows.length === 1 ? "קופון אחד" : `${rows.length} קופונים`}
                  </Text>
                </View>
              </View>
            </View>
          </View>

          
<ScrollView style={styles.bodyScroll} contentContainerStyle={styles.body}>
            {rows.map((c) => {
              const total = c.value || 0;
              const used = couponUsedValue(c);
              const remaining = Math.max(0, total - used);
              const usedPct = total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0;

              const days = daysUntil(c.expiration);
              const isFullyUsed = isCouponUsed(c);
              const isExpired = isCouponExpired(c);
              const isExpiringSoon = days !== null && days >= 0 && days <= 14;

              const formattedExpiry = formatDateShort(c.expiration);
              const daysLabel = isExpired
                ? "פג תוקף"
                : isFullyUsed
                  ? "נוצל במלואו"
                  : isExpiringSoon
                    ? `נותרו ${days} ימים`
                    : formattedExpiry
                      ? `בתוקף עד: ${formattedExpiry}`
                      : "ללא תוקף";

              // Green by default, by product decision. Spent or out of date
              // keeps its red, which is the one case worth interrupting on.
              const daysColor = isExpired || isFullyUsed ? theme.danger : theme.success;

              const isInactive = isFullyUsed || isExpired;

              return (
                <CouponRow
                  key={c.id}
                  coupon={c}
                  onOpenCode={() => handleOpenCode(c)}
                  onReportUsage={() => setUsageCoupon(c)}
                  style={[
                    styles.couponCard,
                    {
                      backgroundColor: theme.card,
                      borderColor: theme.border,
                    },
                  ]}
                >
                  <View>
                    <View style={styles.amountRow}>
                      <Text
                        style={[styles.remaining, { color: theme.text }]}
                        maxFontSizeMultiplier={1.3}
                      >
                        {formatIls(remaining)}
                      </Text>
                      {used > 0 ? (
                        <Text style={[styles.ofTotal, { color: theme.textSubtle }]}>
                          מתוך {formatIls(total)}
                        </Text>
                      ) : null}
                    </View>

                    <View style={[styles.track, { backgroundColor: theme.track }]}>
                      <View
                        style={[
                          styles.fill,
                          {
                            width: `${usedPct}%`,
                            backgroundColor: isInactive ? theme.textSubtle : brand,
                          },
                        ]}
                      />
                    </View>
                  </View>

                  <View style={styles.metaRow}>
                    <Text
                      numberOfLines={1}
                      maxFontSizeMultiplier={1.3}
                      style={[styles.code, { color: theme.label }]}
                    >
                      {c.code || "—"}
                    </Text>
                    <Text style={[styles.days, { color: daysColor }]}>{daysLabel}</Text>
                  </View>

                  {/* Copying the code was reachable only by tapping the row, so
                      the one thing the sheet is opened for had no visible
                      affordance. It is now the only filled control in it. */}
                  {c.code ? (
                    <View style={styles.copyRow}>
                    <Pressable
                      onPress={() => copyRowCode(c)}
                      accessibilityRole="button"
                      accessibilityLabel={`העתקת הקוד של ${c.company}`}
                      style={[styles.copyBtn, styles.copyBtnFlex, { backgroundColor: brand }]}
                    >
                      {copiedRowId === c.id ? (
                        <Check size={14} color={headText} />
                      ) : (
                        <Copy size={14} color={headText} />
                      )}
                      <Text style={[styles.copyBtnText, { color: headText }]}>
                        {copiedRowId === c.id ? "הועתק" : "העתקת קוד"}
                      </Text>
                    </Pressable>
                    {getRedeemTarget(c.company) ? (
                      <Pressable
                        onPress={() => copyRowCode(c, true)}
                        accessibilityRole="button"
                        accessibilityLabel="העתקה ופתיחה ב-Wolt"
                        hitSlop={4}
                        style={[styles.redeemIconBtn, { borderColor: brand }]}
                      >
                        <ExternalLink size={16} color={brand} />
                      </Pressable>
                    ) : null}
                    </View>
                  ) : null}

                  {c.card_exp || c.cvv ? (
                    <View
                      style={[styles.cardDetailsRow, { borderTopColor: theme.divider }]}
                    >
                      {c.card_exp ? (
                        <View style={styles.cardDetailItem}>
                          <Text style={[styles.cardDetailLabel, { color: theme.textMuted }]}>
                            תוקף כרטיס:
                          </Text>
                          <Text style={[styles.cardDetailVal, { color: theme.text }]} selectable>
                            {c.card_exp}
                          </Text>
                        </View>
                      ) : null}

                      {c.card_exp && c.cvv ? (
                        <View
                          style={[
                            styles.cardDetailDivider,
                            { backgroundColor: theme.divider },
                          ]}
                        />
                      ) : null}

                      {c.cvv ? (
                        <View style={styles.cardDetailItem}>
                          <Text style={[styles.cardDetailLabel, { color: theme.textMuted }]}>
                            {"‪CVV:‬"}
                          </Text>
                          <Text style={[styles.cardDetailVal, { color: theme.text }]} selectable>
                            {c.cvv}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  ) : null}
                </CouponRow>
              );
            })}
          </ScrollView>

        {/* Enlarged code, opened by tapping a row */}
        {openCode ? (
          <View style={styles.codeOverlay}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpenCode(null)} />

            <View style={[styles.codeCard, { backgroundColor: theme.card }]}>
              {/* Brand strip: the same header language as the coupon cards */}
              <View style={[styles.codeHead, { backgroundColor: brand }]}>
                <Text numberOfLines={1} style={[styles.codeCompany, { color: headText }]}>
                  {openCode.company}
                </Text>
                <View style={[styles.codeLogoFrame, { backgroundColor: theme.card }]}>
                  <Image
                    source={getCompanyLogoSource(openCode.company || "")}
                    style={styles.codeLogo}
                    resizeMode="contain"
                  />
                </View>
              </View>

              <View style={styles.codeBody}>
                <CouponCodeBox
                  code={openCode.code || ""}
                  cardExp={openCode.card_exp}
                  cvv={openCode.cvv}
                  label="קוד הקופון"
                />

                <View style={[styles.codeBalance, { backgroundColor: theme.inputBg }]}>
                  <Text style={[styles.codeBalanceLabel, { color: theme.textMuted }]}>
                    יתרה:
                  </Text>
                  <Text
                    style={[styles.codeBalanceValue, { color: theme.text }]}
                    maxFontSizeMultiplier={1.3}
                  >
                    {formatIls(Math.max(0, couponRemainingValue(openCode)))}
                  </Text>
                </View>

                <View style={styles.codePrimaryRow}>
                <Pressable
                  onPress={() => handleCopy()}
                  style={[styles.codePrimaryBtn, styles.codePrimaryFlex, { backgroundColor: theme.primary }]}
                  accessibilityLabel="העתקת קוד"
                >
                  {copied ? <Check size={16} color="#ffffff" /> : <Copy size={16} color="#ffffff" />}
                  <Text style={styles.codePrimaryText}>
                    {copied ? "הועתק" : "העתקת קוד"}
                  </Text>
                </Pressable>
                {getRedeemTarget(openCode.company) ? (
                  <Pressable
                    onPress={() => handleCopy(true)}
                    accessibilityRole="button"
                    accessibilityLabel="העתקה ופתיחה ב-Wolt"
                    style={[styles.codeRedeemIconBtn, { borderColor: theme.primary }]}
                  >
                    <ExternalLink size={18} color={theme.primary} />
                  </Pressable>
                ) : null}
                </View>

                <View style={styles.codeSecondaryRow}>
                  <Pressable
                    onPress={() => handleReportUsage(openCode)}
                    style={[styles.codeSecondaryBtn, { backgroundColor: theme.inputBg }]}
                    accessibilityLabel="דיווח שימוש"
                  >
                    <ReceiptText size={15} color={theme.label} />
                    <Text numberOfLines={1} style={[styles.codeSecondaryText, { color: theme.label }]}>
                      שימוש
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={() => handleOpenDetail(openCode)}
                    style={[styles.codeSecondaryBtn, { backgroundColor: theme.inputBg }]}
                    accessibilityLabel="מעבר לעמוד הקופון"
                  >
                    <ExternalLink size={15} color={theme.label} />
                    <Text numberOfLines={1} style={[styles.codeSecondaryText, { color: theme.label }]}>
                      פרטים
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={() => handleEdit(openCode)}
                    style={[styles.codeSecondaryBtn, { backgroundColor: theme.inputBg }]}
                    accessibilityLabel="עריכת קופון"
                  >
                    <Pencil size={15} color={theme.label} />
                    <Text numberOfLines={1} style={[styles.codeSecondaryText, { color: theme.label }]}>
                      עריכה
                    </Text>
                  </Pressable>
                </View>

                <Pressable onPress={() => setOpenCode(null)} style={styles.codeClose}>
                  <Text style={[styles.codeCloseText, { color: theme.textMuted }]}>סגירה</Text>
                </Pressable>
              </View>
            </View>
          </View>
        ) : null}

        <QuickUsageModal
          visible={Boolean(usageCoupon)}
          onClose={() => setUsageCoupon(null)}
          onUsageSaved={onClose}
          coupons={coupons}
          preselectedCoupon={usageCoupon}
        />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    width: "100%",
    overflow: "hidden",
  },
  // On an iPad it floats above the bottom edge as a card, like every other
  // sheet in the app.
  head: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 16,
  },
  closeBtn: {
    position: "absolute",
    top: 14,
    left: 14,
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
    opacity: 0.7,
  },
  headRow: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 12,
    // Clears the close button, which floats at the top-left of the band.
    paddingLeft: 40,
  },
  logoFrame: {
    width: 52,
    height: 52,
    borderRadius: radii.lg,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  logo: {
    width: "76%",
    height: "76%",
  },
  headText: {
    flex: 1,
  },
  headTitle: {
    fontFamily: fonts.display,
    fontSize: 20,
    fontWeight: "800",
    textAlign: "right",
  },
  headMeta: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 7,
    marginTop: 3,
  },
  headAmount: {
    fontFamily: fonts.display,
    fontSize: 15,
    fontWeight: "700",
    letterSpacing: -0.2,
  },
  headDot: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
  },
  headCount: {
    fontFamily: fonts.body,
    fontSize: 13,
  },
  bodyScroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  body: {
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 24,
    gap: 12,
  },
  couponCard: {
    borderRadius: radii.lg,
    borderWidth: 1,
    padding: 16,
    gap: 12,
    overflow: "hidden",
  },
  amountRow: {
    flexDirection: "row-reverse",
    alignItems: "baseline",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  remaining: {
    fontFamily: fonts.display,
    fontSize: 30,
    lineHeight: 34,
    fontWeight: "800",
    letterSpacing: -0.5,
  },
  ofTotal: {
    fontFamily: fonts.body,
    fontSize: 12,
  },
  track: {
    height: 6,
    borderRadius: radii.pill,
    overflow: "hidden",
    flexDirection: "row-reverse",
  },
  fill: {
    height: "100%",
    borderRadius: radii.pill,
  },
  copyRow: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 8,
  },
  copyBtnFlex: { flex: 1 },
  redeemIconBtn: {
    width: 40,
    height: 40,
    borderRadius: radii.md,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  codePrimaryRow: {
    marginTop: 6,
    width: "100%",
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 8,
  },
  codePrimaryFlex: { flex: 1, width: undefined, marginTop: 0 },
  codeRedeemIconBtn: {
    width: 46,
    height: 46,
    borderRadius: radii.lg,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  copyBtn: {
    height: 40,
    borderRadius: radii.md,
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  copyBtnText: {
    fontFamily: fonts.bodyBold,
    fontSize: 13,
    fontWeight: "700",
  },
  metaRow: {
    flexDirection: "row-reverse",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: 8,
  },
  code: {
    fontFamily: fonts.display,
    // Readable at arm's length without competing with the balance, which is
    // the one number the card leads on.
    fontSize: 16,
    fontWeight: "700",
    letterSpacing: 0.5,
    writingDirection: "ltr",
  },
  days: {
    fontFamily: fonts.body,
    // Rides along on the code's line at the smallest size on the card: present
    // when looked for, never competing with the code itself.
    fontSize: 10.5,
    fontWeight: "500",
    flexShrink: 0,
  },
  cardDetailsRow: {
    // The details sit on the card behind a rule instead of inside a grey pill,
    // which was a third box in an already layered sheet.
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 10,
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "flex-start",
    gap: 12,
  },
  cardDetailItem: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 4,
  },
  cardDetailLabel: {
    fontFamily: fonts.body,
    fontSize: 12,
  },
  cardDetailVal: {
    fontFamily: fonts.display,
    fontSize: 14,
    fontWeight: "700",
    letterSpacing: 0.5,
    writingDirection: "ltr",
  },
  cardDetailDivider: {
    width: 1,
    height: 14,
  },
  codeOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(15, 23, 42, 0.55)",
    padding: 24,
  },
  codeCard: {
    width: "100%",
    maxWidth: 380,
    borderRadius: radii.sheet,
    overflow: "hidden",
  },
  codeHead: {
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  codeCompany: {
    fontFamily: fonts.display,
    fontSize: 16,
    fontWeight: "800",
    flex: 1,
    textAlign: "right",
  },
  codeLogoFrame: {
    width: 36,
    height: 36,
    borderRadius: radii.md,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  codeLogo: {
    width: 28,
    height: 28,
  },
  codeBody: {
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 14,
    alignItems: "center",
    gap: 10,
  },
  codeBalance: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radii.pill,
  },
  codeBalanceLabel: {
    fontFamily: fonts.body,
    fontSize: 12,
  },
  codeBalanceValue: {
    fontFamily: fonts.bodyBold,
    fontSize: 14,
    fontWeight: "800",
  },
  codePrimaryBtn: {
    marginTop: 6,
    width: "100%",
    height: 46,
    borderRadius: radii.lg,
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  codePrimaryText: {
    fontFamily: fonts.bodyBold,
    color: "#ffffff",
    fontSize: 14,
    fontWeight: "800",
  },
  codeSecondaryRow: {
    flexDirection: "row-reverse",
    gap: 8,
    width: "100%",
  },
  codeSecondaryBtn: {
    flex: 1,
    height: 42,
    borderRadius: radii.lg,
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingHorizontal: 4,
  },
  codeSecondaryText: {
    fontFamily: fonts.bodyBold,
    fontSize: 12.5,
    fontWeight: "700",
  },
  codeClose: {
    paddingVertical: 6,
  },
  codeCloseText: {
    fontFamily: fonts.body,
    fontSize: 13,
  },
});

const rowStyles = StyleSheet.create({
  holdBar: {
    position: "absolute",
    right: 0,
    bottom: 0,
    height: 3,
    borderRadius: 2,
    backgroundColor: "rgba(37, 99, 235, 0.55)",
  },
});
