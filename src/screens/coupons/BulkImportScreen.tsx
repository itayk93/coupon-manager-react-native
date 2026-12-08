import React, { useState } from "react";
import { View, StyleSheet, ScrollView, Pressable, KeyboardAvoidingView, Platform } from 'react-native';
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Layers, Plus, Building2, ChevronLeft } from "lucide-react-native";
import { Header } from "@/components/ui/Header";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { CompanyPickerModal } from "@/components/dashboard/CompanyPickerModal";
import { useAddCoupon, useCoupons } from "@/hooks/useCoupons";
import { splitNewCodes } from "@/lib/couponForm";
import { useAppTheme } from "@/contexts/ThemeContext";
import { useContentStyle } from "@/hooks/useResponsive";
import { notify } from "@/lib/notify";
import { fonts } from "@/lib/theme";
import { rowStart } from "@/lib/rtl";
import { runPool } from "@/lib/runPool";
import { AppText as Text, AppTextInput as TextInput } from '@/components/AppText';

/** Codes sent to the vault at once during a bulk import. */
const BULK_IMPORT_CONCURRENCY = 4;

export function BulkImportScreen() {
  const router = useRouter();
  const { theme } = useAppTheme();
  const contentStyle = useContentStyle("reading");
  const addCoupon = useAddCoupon();
  const { data: allCoupons = [] } = useCoupons();

  const [company, setCompany] = useState("");
  const [value, setValue] = useState("");
  const [cost, setCost] = useState("0");
  const [expiration, setExpiration] = useState("");
  const [bulkCodes, setBulkCodes] = useState("");
  const [isCompanyPickerOpen, setIsCompanyPickerOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleBulkImport = async () => {
    if (!company.trim()) {
      notify.error("יש לבחור חברה");
      return;
    }
    const pasted = bulkCodes
      .split(/[\n,]+/)
      .map((c) => c.trim())
      .filter((c) => c.length > 0);

    if (pasted.length === 0) {
      notify.error("יש להזין לפחות קוד קופון אחד");
      return;
    }

    // Codes the vault already holds, or that appear twice in the box, are
    // skipped rather than stored as a second coupon.
    const { fresh: lines, alreadyHeld, repeated } = splitNewCodes(pasted, allCoupons);
    const skipped = alreadyHeld.length + repeated.length;
    if (lines.length === 0) {
      setBulkCodes("");
      notify.warning("כל הקודים כבר קיימים", `${skipped} קודים כבר במערכת, לא נוסף דבר.`);
      return;
    }

    const numValue = Number(value) || 0;
    const numCost = Number(cost) || 0;
    setLoading(true);

    try {
      // A few codes go out at once instead of one round trip after another —
      // fifty codes used to mean fifty waits in a row. The pool stays small so
      // the vault is not flooded, and one bad code no longer stops the rest.
      const { failed, firstError } = await runPool(lines, BULK_IMPORT_CONCURRENCY, (code) =>
        addCoupon.mutateAsync({
          company: company.trim(),
          code: code,
          value: numValue,
          cost: numCost,
          expiration: expiration.trim() || null,
          used_value: 0,
          status: "פעיל",
        })
      );

      if (failed.length) {
        // Only the failed codes stay in the box, so trying again cannot
        // import the successful ones a second time.
        setBulkCodes(failed.join("\n"));
        notify.error(
          "שגיאה בייבוא מרובה",
          `${lines.length - failed.length} מתוך ${lines.length} קודים יובאו. נכשלו: ${failed.join(", ")}${firstError instanceof Error ? ` (${firstError.message})` : ""}`
        );
        return;
      }

      if (skipped > 0) {
        notify.warning("חלק מהקודים דולגו", `נוספו ${lines.length}, ${skipped} כבר קיימים.`);
      }

      // Nothing in the app links here, so the screen is usually opened from a
      // URL with no history behind it; back() alone would leave the user on
      // a finished import.
      if (router.canGoBack()) router.back();
      else router.replace("/coupons");
    } catch (e: any) {
      notify.error("שגיאה בייבוא מרובה", e.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView edges={[]} style={[styles.safeArea, { backgroundColor: theme.background }]}>
      <Header title="ייבוא קופונים מרובה" showBack onBack={() => router.back()} />

      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <ScrollView
          style={styles.container}
          contentContainerStyle={[styles.scrollContent, contentStyle]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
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
          <Text style={[styles.fieldLabel, { color: theme.text }]}>חברה / רשת *</Text>
          <Pressable
            onPress={() => setIsCompanyPickerOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={company ? `חברה נבחרת: ${company}` : "בחר חברה מהרשימה"}
            style={[
              styles.companySelector,
              { backgroundColor: theme.inputBg, borderColor: theme.border },
            ]}
          >
            <ChevronLeft size={18} color={theme.textMuted} />
            <Text style={[styles.companyText, { color: company ? theme.text : theme.textMuted }]}>
              {company || "בחר חברה…"}
            </Text>
          </Pressable>

          <View style={styles.row}>
            <View style={styles.halfCol}>
              <Input
                label="עלות ליחידה (₪)"
                placeholder="0"
                keyboardType="decimal-pad"
                inputMode="decimal"
                value={cost}
                onChangeText={(v) => setCost(v.replace(",", "."))}
              />
            </View>
            <View style={styles.halfCol}>
              <Input
                label="שווי ליחידה (₪) *"
                placeholder="100"
                keyboardType="decimal-pad"
                inputMode="decimal"
                value={value}
                onChangeText={(v) => setValue(v.replace(",", "."))}
              />
            </View>
          </View>

          <Input
            label="תאריך תפוגה (YYYY-MM-DD)"
            placeholder="2026-12-31"
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            value={expiration}
            onChangeText={setExpiration}
          />

          <Text style={[styles.fieldLabel, { color: theme.text }]}>
            רשימת קודי קופונים (כל קוד בשורה חדשה) *
          </Text>
          <TextInput
            multiline
            numberOfLines={8}
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            accessibilityLabel="רשימת קודי קופונים"
            placeholder={`111222333\n444555666\n777888999`}
            placeholderTextColor={theme.textMuted}
            value={bulkCodes}
            onChangeText={setBulkCodes}
            style={[
              styles.bulkInput,
              {
                backgroundColor: theme.inputBg,
                borderColor: theme.border,
                color: theme.text,
              },
            ]}
          />

          <Button
            title="ייבא קופונים לארנק"
            onPress={handleBulkImport}
            loading={loading}
            icon={<Layers size={18} color="#ffffff" />}
            style={{ marginTop: 16 }}
          />
        </View>
        </ScrollView>
      </KeyboardAvoidingView>

      <CompanyPickerModal
        visible={isCompanyPickerOpen}
        onClose={() => setIsCompanyPickerOpen(false)}
        onSelect={setCompany}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  container: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    paddingBottom: 40,
  },
  card: {
    borderRadius: 22,
    padding: 18,
    borderWidth: 1,
  },
  fieldLabel: {
    fontFamily: fonts.bodyBold,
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
    borderWidth: 1,
    marginBottom: 14,
  },
  companyText: {
    fontFamily: fonts.bodyBold,
    fontSize: 14,
    fontWeight: "600",
  },
  row: {
    flexDirection: rowStart,
    gap: 10,
  },
  halfCol: {
    flex: 1,
    minWidth: 0,
  },
  bulkInput: {
    fontFamily: fonts.body,
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    height: 160,
    textAlignVertical: "top",
    textAlign: "right",
    fontSize: 14,
    lineHeight: 22,
  },
});
