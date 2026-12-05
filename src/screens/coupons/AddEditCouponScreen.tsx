import React from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  Image,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Building2, ChevronDown, ChevronLeft, Plus, X } from "lucide-react-native";
import { Header } from "@/components/ui/Header";
import { Kuponi } from "@/components/ui/Kuponi";
import { Input } from "@/components/ui/input";
import { DateField } from "@/components/ui/DateField";
import { AppSwitch } from "@/components/ui/AppSwitch";
import { Button } from "@/components/ui/button";
import { CompanyPickerModal } from "@/components/dashboard/CompanyPickerModal";
import { useCoupon, useCoupons, DecryptedCoupon } from "@/hooks/useCoupons";
import { useCouponForm } from "@/hooks/useCouponForm";
import { AUTO_PROVIDERS, findDuplicateCoupons } from "@/lib/couponForm";
import { getCompanyLogoSource } from "@/lib/companyLogos";
import { useAppTheme } from "@/contexts/ThemeContext";
import { useContentStyle } from "@/hooks/useResponsive";
import { getSharedCouponImport, getSharedCouponImportCount } from "@/lib/sharedCouponImport";

type CouponFormProps = {
  existingCoupon?: DecryptedCoupon;
  initialCompany?: string;
  initialCode?: string;
  initialValue?: string;
  initialCost?: string;
  initialExpiration?: string;
  initialDescription?: string;
  initialCvv?: string;
  initialCardExp?: string;
  initialRedemptionUrl?: string;
  returnAfterSave?: boolean;
  allowEmptyCode?: boolean;
  /** 1-based position and total when reviewing a multi-coupon import. */
  batchPosition?: { index: number; total: number };
  onNext?: () => void;
  onPrev?: () => void;
  /** Set only when every coupon in the import is already held. */
  onFinish?: () => void;
};

/**
 * Route entry for both `/coupons/add` and `/coupons/edit?couponId=`.
 *
 * Edit mode only receives the coupon id over the URL, so the coupon is fetched
 * by id here and the form is mounted once the data is available. That keeps the
 * form's state initialisers synchronous and avoids syncing props into state.
 */
export function AddEditCouponScreen() {
  const { theme } = useAppTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{
    couponId?: string;
    initialCompany?: string;
    initialCode?: string;
    initialValue?: string;
    initialCost?: string;
    initialExpiration?: string;
    initialDescription?: string;
    initialCvv?: string;
    initialCardExp?: string;
    initialImportId?: string;
    initialImportIndex?: string;
    initialRedemptionUrl?: string;
    returnToPrevious?: string;
  }>();

  const couponIdentifier = params.couponId;
  const isEditing = couponIdentifier !== undefined;
  const importIndex = Number(params.initialImportIndex ?? 0) || 0;
  const importedCoupon = getSharedCouponImport(params.initialImportId, importIndex);
  const importTotal = getSharedCouponImportCount(params.initialImportId);
  const hasNextImport = importIndex + 1 < importTotal;
  // Replace rather than push so back still leaves the whole batch, not one coupon.
  const goToImport = (index: number) =>
    router.replace({
      pathname: "/coupons/add",
      params: {
        initialImportId: params.initialImportId,
        initialImportIndex: String(index),
        ...(params.returnToPrevious ? { returnToPrevious: params.returnToPrevious } : {}),
      },
    });
  const goToNextImport = () => goToImport(importIndex + 1);
  const goToPrevImport = () => goToImport(importIndex - 1);

  const { data: existingCoupon, isLoading, isError } = useCoupon(couponIdentifier);
  const { data: allCoupons = [] } = useCoupons();
  // "Done" is only offered when there is nothing left to add: every coupon in
  // the message is already in the wallet.
  const allImportsHeld =
    importTotal > 0 &&
    Array.from({ length: importTotal }, (_, i) => getSharedCouponImport(params.initialImportId, i)).every(
      (c) => Boolean(c?.code) && findDuplicateCoupons(c!.code!, allCoupons).length > 0
    );

  if (isEditing && (isLoading || (!existingCoupon && !isError))) {
    return (
      <SafeAreaView edges={[]} style={[styles.safeArea, { backgroundColor: theme.background }]}>
        <Header title="עריכת קופון" showBack onBack={() => router.back()} />
        <View style={styles.stateContainer}>
          <Text style={{ color: theme.textMuted }}>טוען נתוני קופון...</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (isEditing && !existingCoupon) {
    return (
      <SafeAreaView edges={[]} style={[styles.safeArea, { backgroundColor: theme.background }]}>
        <Header title="עריכת קופון" showBack onBack={() => router.back()} />
        <View style={styles.stateContainer}>
          <Text style={{ color: theme.danger }}>לא ניתן לטעון את הקופון לעריכה</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <CouponForm
      key={params.initialImportId ? `${params.initialImportId}-${importIndex}` : couponIdentifier || "new-coupon"}
      existingCoupon={existingCoupon}
      initialCompany={importedCoupon?.company || params.initialCompany}
      initialCode={importedCoupon?.code || params.initialCode}
      initialValue={importedCoupon?.value != null ? String(importedCoupon.value) : params.initialValue}
      initialCost={importedCoupon?.cost ? String(importedCoupon.cost) : params.initialCost}
      initialExpiration={importedCoupon?.expiration?.slice(0, 10) || params.initialExpiration}
      initialDescription={importedCoupon?.description || params.initialDescription}
      initialCvv={importedCoupon?.cvv || params.initialCvv}
      initialCardExp={importedCoupon?.card_exp || params.initialCardExp}
      initialRedemptionUrl={importedCoupon?.redemption_url || params.initialRedemptionUrl}
      returnAfterSave={params.returnToPrevious === "1"}
      allowEmptyCode={Boolean(importedCoupon && !importedCoupon.code)}
      batchPosition={importTotal > 1 ? { index: importIndex + 1, total: importTotal } : undefined}
      onNext={hasNextImport ? goToNextImport : undefined}
      onPrev={importIndex > 0 ? goToPrevImport : undefined}
      onFinish={allImportsHeld ? () => router.replace("/(tabs)") : undefined}
    />
  );
}

function CouponForm({
  existingCoupon,
  initialCompany,
  initialCode,
  initialValue,
  initialCost,
  initialExpiration,
  initialDescription,
  initialCvv,
  initialCardExp,
  initialRedemptionUrl,
  returnAfterSave,
  allowEmptyCode,
  batchPosition,
  onNext,
  onPrev,
  onFinish,
}: CouponFormProps) {
  const { theme } = useAppTheme();
  const contentStyle = useContentStyle("reading");
  const router = useRouter();
  const [showAdvanced, setShowAdvanced] = React.useState(
    Boolean(
      existingCoupon ||
        (initialCost && initialCost !== "0") ||
        initialDescription ||
        initialCvv ||
        initialCardExp ||
        initialRedemptionUrl
    )
  );

  const {
    isEditing,
    duplicates,
    showAutoUsageUpdater,
    isSaving,
    canSubmit,
    company,
    code,
    setCode,
    value,
    setValue,
    cost,
    setCost,
    expiration,
    setExpiration,
    isOneTime,
    setIsOneTime,
    purpose,
    setPurpose,
    description,
    setDescription,
    includeCardInfo,
    setIncludeCardInfo,
    cvv,
    setCvv,
    cardExp,
    setCardExp,
    autoProvider,
    setAutoProvider,
    redemptionUrl,
    setRedemptionUrl,
    tags,
    newTagInput,
    setNewTagInput,
    handleAddTag,
    handleRemoveTag,
    isCompanyPickerOpen,
    setIsCompanyPickerOpen,
    handleSelectCompany,
    errors,
    handleSubmit,
  } = useCouponForm({
    existingCoupon,
    initialCompany,
    initialCode,
    initialValue,
    initialCost,
    initialExpiration,
    initialDescription,
    initialCvv,
    initialCardExp,
    initialRedemptionUrl,
    returnAfterSave,
    allowEmptyCode,
    onSavedGoToNext: onNext,
  });

  // A code the user already holds cannot be added again: the form is hidden
  // until the existing coupon is deleted.
  const blocked = duplicates.length > 0;

  return (
    <SafeAreaView edges={[]} style={[styles.safeArea, { backgroundColor: theme.background }]}>
      <Header
        title={isEditing ? "עריכת קופון" : "הוספת קופון"}
        subtitle={batchPosition ? `קופון ${batchPosition.index} מתוך ${batchPosition.total}` : undefined}
        showBack
        onBack={() => router.back()}
        rightAction={
          onNext || onPrev ? (
            <View style={styles.batchNav}>
              {onPrev ? (
                <Pressable
                  onPress={onPrev}
                  style={[styles.skipButton, { backgroundColor: theme.surfaceAlt }]}
                  accessibilityRole="button"
                  accessibilityLabel="חזרה לקופון הקודם"
                >
                  <Text style={[styles.skipButtonText, { color: theme.primary }]}>הקודם</Text>
                </Pressable>
              ) : null}
              {onNext ? (
                <Pressable
                  onPress={onNext}
                  style={[styles.skipButton, { backgroundColor: theme.surfaceAlt }]}
                  accessibilityRole="button"
                  accessibilityLabel="דילוג לקופון הבא בלי לשמור"
                >
                  <Text style={[styles.skipButtonText, { color: theme.primary }]}>דלג</Text>
                </Pressable>
              ) : null}
            </View>
          ) : undefined
        }
      />

      {/* iOS adjusts the ScrollView inset natively below. Android instead
          shrinks this viewport; using both mechanisms would double the gap. */}
      <KeyboardAvoidingView
        style={styles.keyboardAvoider}
        behavior="height"
        enabled={Platform.OS === "android"}
      >
        <ScrollView
          style={styles.container}
          contentContainerStyle={[styles.scrollContent, contentStyle]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
          automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
        >
        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.card,
              borderColor: theme.cardBorder,
            },
          ]}
        >
          {!blocked ? (
            <>
          <SectionTitle>הקופון</SectionTitle>

          {/* Company Picker */}
          <Text style={[styles.fieldLabel, { color: theme.text }]}>
            חברה / רשת *
          </Text>
          <Pressable
            onPress={() => setIsCompanyPickerOpen(true)}
            style={[
              styles.companySelector,
              {
                backgroundColor: theme.inputBg,
                borderColor: errors.company ? theme.danger : theme.border,
              },
            ]}
          >
            <ChevronLeft size={18} color={theme.textMuted} />
            <View style={styles.selectedCompanyPreview}>
              <Text
                style={[
                  styles.companySelectorText,
                  { color: company ? theme.text : theme.textSubtle },
                ]}
              >
                {company || "בחר חברה מרשימה..."}
              </Text>
              {company ? (
                <Image
                  source={getCompanyLogoSource(company)}
                  style={styles.selectedLogo}
                  resizeMode="contain"
                />
              ) : (
                <Building2 size={20} color={theme.textMuted} />
              )}
            </View>
          </Pressable>
          {errors.company ? (
            <Text style={[styles.errorText, { color: theme.danger }]}>
              {errors.company}
            </Text>
          ) : null}

            </>
          ) : null}

          {/* Code */}
          <Input
            label={allowEmptyCode ? "קוד הקופון (עדיין לא התקבל)" : "קוד הקופון *"}
            placeholder="קוד הקופון..."
            value={code}
            onChangeText={setCode}
            error={errors.code}
          />

          {duplicates.length > 0 ? (
            <View
              style={[
                styles.duplicateBanner,
                { backgroundColor: theme.surfaceAlt, borderColor: theme.warning },
              ]}
            >
              {/* The server said this exact code already lives in the wallet;
                  the shake is his answer, not decoration. */}
              <Kuponi state="shake" size="small" loop={false} />
              <Text style={[styles.duplicateTitle, { color: theme.text }]}>
                {duplicates.some((c) => c.status === "נוצל")
                  ? "כבר השתמשת בקופון עם הקוד הזה"
                  : "כבר יש לך את הקופון הזה במערכת"}
              </Text>
              <Text style={[styles.duplicateHint, { color: theme.textMuted }]}>
                אי אפשר להוסיף קופון עם אותו קוד. כדי להוסיף אותו מחדש, קודם מוחקים את הקיים.
              </Text>
              <Button
                title="עבור לקופון"
                variant="outline"
                onPress={() =>
                  router.push({
                    pathname: "/coupons/[id]",
                    params: { id: String(duplicates[0].id) },
                  })
                }
              />
              {onNext ? (
                <Button title="דלג לקופון הבא" onPress={onNext} />
              ) : null}
              {onPrev ? (
                <Button title="חזרה לקופון הקודם" variant="outline" onPress={onPrev} />
              ) : null}
              {onFinish ? <Button title="סיום" onPress={onFinish} /> : null}
            </View>
          ) : null}

          {!blocked ? (
            <>
          <SectionTitle>פרטי השובר</SectionTitle>

          {/* Value */}
          <Input
            label="שווי הקופון (₪) *"
            placeholder="0.00"
            keyboardType="decimal-pad"
            value={value}
            onChangeText={(v) => setValue(v.replace(",", "."))}
            error={errors.value}
          />

          {/* Expiration */}
          <DateField
            label="תאריך תפוגה"
            value={expiration}
            onChange={setExpiration}
            placeholder="בחירת תאריך"
            helperText="בחירה מלוח השנה (פורמט: שנה-חודש-יום)"
          />

          <Pressable
            onPress={() => setShowAdvanced((value) => !value)}
            accessibilityRole="button"
            accessibilityState={{ expanded: showAdvanced }}
            style={[styles.advancedToggle, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }]}
          >
            <ChevronDown
              size={18}
              color={theme.primary}
              style={{ transform: [{ rotate: showAdvanced ? "180deg" : "0deg" }] }}
            />
            <View style={styles.switchLabelContainer}>
              <Text style={[styles.switchLabel, { color: theme.text }]}>פרטים נוספים</Text>
              <Text style={[styles.switchSub, { color: theme.textMuted }]}>
                עלות, קופון חד־פעמי, הערות, קישור, פרטי כרטיס ותגיות
              </Text>
            </View>
          </Pressable>

          {showAdvanced ? <>

          {/* Cost */}
          <Input
            label="עלות הקנייה (₪)"
            placeholder="0.00"
            keyboardType="decimal-pad"
            value={cost}
            onChangeText={(v) => setCost(v.replace(",", "."))}
            helperText="כמה שילמת בפועל (לחישוב חיסכון)"
          />

          {/* One-time coupon switch */}
          <View
            style={[
              styles.switchRow,
              {
                backgroundColor: theme.surfaceAlt,
                borderColor: theme.border,
              },
            ]}
          >
            <AppSwitch
              value={isOneTime}
              onValueChange={(enabled) => {
                setIsOneTime(enabled);
                if (!enabled) setPurpose("");
              }}
            />
            <View style={styles.switchLabelContainer}>
              <Text style={[styles.switchLabel, { color: theme.text }]}>קופון חד־פעמי</Text>
              <Text style={[styles.switchSub, { color: theme.textMuted }]}>הקופון מיועד למימוש אחד בלבד</Text>
            </View>
          </View>

          {isOneTime ? (
            <Input
              label="מטרת הקופון"
              placeholder="למשל: ארוחת ערב, מתנה..."
              value={purpose}
              onChangeText={setPurpose}
              autoFocus
            />
          ) : null}

          {/* Description */}
          <Input
            label="תיאור / הערות"
            placeholder="למשל: תקף בסניפים בלבד..."
            value={description}
            onChangeText={setDescription}
          />

          {/* Redemption URL */}
          <Input
            label="קישור למימוש מקוון (URL)"
            placeholder="https://..."
            value={redemptionUrl}
            onChangeText={setRedemptionUrl}
            helperText="קישור ישיר לאתר BuyMe או דף השובר"
          />

          {/* Card Info Switch */}
          <View
            style={[
              styles.switchRow,
              {
                backgroundColor: theme.surfaceAlt,
                borderColor: theme.border,
              },
            ]}
          >
            <AppSwitch
              value={includeCardInfo}
              onValueChange={setIncludeCardInfo}
            />
            <View style={styles.switchLabelContainer}>
              <Text style={[styles.switchLabel, { color: theme.text }]}>
                הוספת פרטי כרטיס (CVV / תוקף)
              </Text>
              <Text style={[styles.switchSub, { color: theme.textMuted }]}>
                לקופונים הדורשים קוד אבטחה בקופה
              </Text>
            </View>
          </View>

          {includeCardInfo ? (
            <View style={styles.row}>
              <View style={styles.halfCol}>
                <Input
                  label="תוקף כרטיס (MM/YY)"
                  placeholder="08/28"
                  value={cardExp}
                  onChangeText={setCardExp}
                />
              </View>
              <View style={styles.halfCol}>
                <Input
                  label="CVV / קוד סודי"
                  placeholder="123"
                  keyboardType="numeric"
                  value={cvv}
                  onChangeText={setCvv}
                />
              </View>
            </View>
          ) : null}

          {/* Auto usage updater — maintainer account only */}
          {showAutoUsageUpdater ? (
            <View
              style={[
                styles.autoProviderCard,
                {
                  backgroundColor: theme.surfaceAlt,
                  borderColor: theme.border,
                },
              ]}
            >
              <Text style={[styles.switchLabel, { color: theme.text }]}>
                עדכון יתרה אוטומטי
              </Text>
              <Text style={[styles.switchSub, { color: theme.textMuted }]}>
                בחירת ספק למשיכת יתרה עדכנית באופן אוטומטי
              </Text>
              <View style={styles.autoProviderRow}>
                {[null, ...AUTO_PROVIDERS].map((provider) => {
                  const isSelected = autoProvider === provider;
                  return (
                    <Pressable
                      key={provider ?? "none"}
                      onPress={() => setAutoProvider(provider)}
                      style={[
                        styles.autoProviderChip,
                        {
                          backgroundColor: isSelected
                            ? theme.primary
                            : theme.surface,
                          borderColor: isSelected
                            ? theme.primary
                            : theme.inputBorder,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.autoProviderChipText,
                          { color: isSelected ? "#ffffff" : theme.text },
                        ]}
                      >
                        {provider ?? "ללא"}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}

          {/* Tags Section */}
          <Text style={[styles.fieldLabel, { color: theme.text }]}>תגיות</Text>
          <View style={styles.addTagRow}>
            <Pressable
              onPress={handleAddTag}
              style={[styles.addTagBtn, { backgroundColor: theme.primary }]}
            >
              <Plus size={18} color="#ffffff" />
            </Pressable>
            <Input
              placeholder="הוסף תגית..."
              value={newTagInput}
              onChangeText={setNewTagInput}
              containerStyle={{ flex: 1, marginBottom: 0 }}
            />
          </View>

          <View style={styles.tagsContainer}>
            {tags.map((t) => (
              <View
                key={t}
                style={[
                  styles.tagBadge,
                  { backgroundColor: theme.surfaceAlt },
                ]}
              >
                <Pressable
                  onPress={() => handleRemoveTag(t)}
                  accessibilityRole="button"
                  accessibilityLabel={`הסרת התגית ${t}`}
                  hitSlop={8}
                >
                  <X size={14} color={theme.primary} />
                </Pressable>
                <Text style={[styles.tagBadgeText, { color: theme.text }]}>
                  #{t}
                </Text>
              </View>
            ))}
          </View>
          </> : null}


            </>
          ) : null}
        </View>
        </ScrollView>

        {/* Sticky save: the form is long, so the primary action stays above
            the nav instead of waiting at the bottom of the scroll. */}
        {!blocked ? (
          <View style={[styles.footer, { backgroundColor: theme.card, borderTopColor: theme.cardBorder }]}>
            <Button
              title={isEditing ? "שמור שינויים" : onNext ? "שמור והמשך לקופון הבא" : "הוסף קופון לארנק"}
              onPress={handleSubmit}
              loading={isSaving}
              disabled={!canSubmit || isSaving}
            />
          </View>
        ) : null}
      </KeyboardAvoidingView>

      <CompanyPickerModal
        visible={isCompanyPickerOpen}
        onClose={() => setIsCompanyPickerOpen(false)}
        onSelect={handleSelectCompany}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  batchNav: {
    flexDirection: "row",
    gap: 8,
  },
  skipButton: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
  },
  skipButtonText: {
    fontSize: 14,
    fontWeight: "700",
  },
  safeArea: {
    flex: 1,
  },
  stateContainer: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  container: {
    flex: 1,
  },
  keyboardAvoider: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    paddingBottom: 24,
  },
  footer: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  card: {
    borderRadius: 24,
    padding: 20,
    borderWidth: 1,
  },
  fieldLabel: {
    fontSize: 14,
    fontWeight: "600",
    marginBottom: 6,
    textAlign: "right",
  },
  companySelector: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    height: 48,
    borderRadius: 12,
    borderWidth: 1.5,
    marginBottom: 14,
  },
  selectedCompanyPreview: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 8,
  },
  selectedLogo: {
    width: 24,
    height: 24,
    borderRadius: 6,
  },
  companySelectorText: {
    fontSize: 15,
    fontWeight: "600",
  },
  duplicateBanner: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 8,
    marginTop: -8,
    marginBottom: 12,
  },
  duplicateHint: {
    fontSize: 13,
    textAlign: "right",
  },
  duplicateTitle: {
    fontSize: 14,
    fontWeight: "700",
    textAlign: "right",
  },
  errorText: {
    fontSize: 12,
    marginTop: -8,
    marginBottom: 12,
    textAlign: "right",
  },
  row: {
    flexDirection: "row-reverse",
    gap: 12,
  },
  halfCol: {
    flex: 1,
  },
  switchRow: {
    flexDirection: "row-reverse",
    justifyContent: "space-between",
    alignItems: "center",
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 14,
  },
  advancedToggle: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 14,
  },
  switchLabelContainer: {
    flex: 1,
    alignItems: "flex-end",
    marginRight: 10,
  },
  switchLabel: {
    fontSize: 14,
    fontWeight: "700",
  },
  switchSub: {
    fontSize: 12,
    lineHeight: 16,
    marginTop: 2,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.3,
    textAlign: "right",
    marginTop: 8,
    marginBottom: 10,
  },
  autoProviderCard: {
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 14,
    alignItems: "flex-end",
  },
  autoProviderRow: {
    flexDirection: "row-reverse",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 10,
  },
  autoProviderChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1.5,
  },
  autoProviderChipText: {
    fontSize: 13,
    fontWeight: "700",
  },
  addTagRow: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 8,
    marginBottom: 10,
  },
  addTagBtn: {
    width: 48,
    height: 48,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  tagsContainer: {
    flexDirection: "row-reverse",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 10,
  },
  tagBadge: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  tagBadgeText: {
    fontSize: 12,
    fontWeight: "700",
  },
});

function SectionTitle({ children }: { children: string }) {
  const { theme } = useAppTheme();
  return (
    <Text accessibilityRole="header" style={[styles.sectionTitle, { color: theme.label }]}>
      {children}
    </Text>
  );
}
