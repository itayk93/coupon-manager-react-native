import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { AppText as Text } from "@/components/AppText";
import { CompanySheetContent } from "@/components/dashboard/CompanySheetContent";
import { useAppTheme } from "@/contexts/ThemeContext";
import { useCoupons } from "@/hooks/useCoupons";
import { companyKey } from "@/lib/companyName";
import { fonts, radii } from "@/lib/theme";

/**
 * PILOT: CompanySheet as a native form sheet.
 *
 * The dashboard's company sheet used to be a hand-rolled Modal with a
 * PanResponder drag-to-close. This route presents the same content with the
 * platform's own sheet (react-native-screens formSheet): native grabber,
 * native swipe-to-dismiss, native detents. Only the dashboard (Home) links
 * here while the pilot runs; the companies tab still uses the modal.
 */
export default function CompanySheetRoute() {
  const { company } = useLocalSearchParams<{ company?: string }>();
  const router = useRouter();
  const { theme } = useAppTheme();
  const { data: coupons = [], isLoading } = useCoupons();

  const companyParam = typeof company === "string" ? company.trim() : "";
  // A company name is only usable if the wallet actually has a coupon for it.
  // While the wallet is still loading, render the sheet so a valid link never
  // flashes the recovery screen.
  const known =
    companyParam.length > 0 &&
    (isLoading || coupons.some((c) => companyKey(c.company) === companyKey(companyParam)));

  return (
    <>
      <Stack.Screen
        options={{
          presentation: "formSheet",
          headerShown: false,
          sheetGrabberVisible: true,
          sheetAllowedDetents: [0.85, 1.0],
          sheetCornerRadius: 16,
          contentStyle: { backgroundColor: "transparent" },
        }}
      />
      {known ? (
        <CompanySheetContent
          company={companyParam}
          coupons={coupons}
          onClose={() => router.back()}
        />
      ) : (
        <SafeAreaView style={[styles.fallback, { backgroundColor: theme.background }]}>
          <View style={styles.fallbackInner}>
            <Text style={[styles.fallbackTitle, { color: theme.text }]}>
              החברה לא נמצאה
            </Text>
            <Text style={[styles.fallbackText, { color: theme.textMuted }]}>
              הקישור לא מוביל לחברה שיש לך קופון ממנה. אפשר לחזור או לעבור לרשימת החברות.
            </Text>
            <Pressable
              onPress={() => router.replace("/companies")}
              accessibilityRole="button"
              accessibilityLabel="לכל החברות"
              style={[styles.primaryButton, { backgroundColor: theme.primary }]}
            >
              <Text style={[styles.primaryButtonText, { color: "#ffffff" }]}>לכל החברות</Text>
            </Pressable>
            <Pressable
              onPress={() => (router.canGoBack() ? router.back() : router.replace("/companies"))}
              accessibilityRole="button"
              accessibilityLabel="חזרה"
              style={styles.backButton}
            >
              <Text style={[styles.backButtonText, { color: theme.primary }]}>חזרה</Text>
            </Pressable>
          </View>
        </SafeAreaView>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  fallback: { flex: 1 },
  fallbackInner: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    gap: 12,
  },
  fallbackTitle: {
    fontFamily: fonts.display,
    fontSize: 20,
    fontWeight: "700",
    textAlign: "center",
  },
  fallbackText: {
    fontFamily: fonts.body,
    fontSize: 14,
    lineHeight: 20,
    textAlign: "center",
  },
  primaryButton: {
    marginTop: 8,
    paddingVertical: 12,
    paddingHorizontal: 28,
    borderRadius: radii.lg,
  },
  primaryButtonText: {
    fontFamily: fonts.bodyBold,
    fontSize: 15,
    fontWeight: "700",
    textAlign: "center",
  },
  backButton: {
    paddingVertical: 8,
    paddingHorizontal: 16,
  },
  backButtonText: {
    fontFamily: fonts.bodyBold,
    fontSize: 14,
    fontWeight: "700",
    textAlign: "center",
  },
});
