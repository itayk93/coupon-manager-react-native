import React from "react";
import { ScrollView, Share, StyleSheet, Pressable, View } from 'react-native';
import { SafeAreaView } from "react-native-safe-area-context";
import * as Clipboard from "expo-clipboard";
import { Copy, Share2 } from "lucide-react-native";
import { Header } from "@/components/ui/Header";
import { useAppTheme } from "@/contexts/ThemeContext";
import { useContentStyle } from "@/hooks/useResponsive";
import { useRouter } from "expo-router";
import { useMyReferralStatus } from "@/hooks/useReferral";
import { referralShareMessage, referralUrl } from "@/lib/referral";
import { fonts, radii, shadows } from "@/lib/theme";
import { notify } from "@/lib/notify";
import { KuponiLoading } from "@/components/ui/KuponiLoading";
import { Kuponi } from "@/components/ui/Kuponi";
import { AppText as Text } from '@/components/AppText';

const APP_BASE_URL = "https://coupons.itaykarkason.com";

/**
 * Where someone in a referral chain gets their own link.
 *
 * The screen shows a code and nothing else. Not who joined, not how many, not
 * how far along they are — that tally is what the pilot pays on, so it lives
 * on the admin tab and nowhere a partner can watch it.
 */
export function InviteScreen() {
  const { theme } = useAppTheme();
  const contentStyle = useContentStyle("reading");
  const router = useRouter();
  const { data: status, isLoading } = useMyReferralStatus();

  if (isLoading) {
    return (
      <SafeAreaView edges={[]} style={[styles.safeArea, { backgroundColor: theme.background }]}>
        <Header title="הזמנת חברים" showBack onBack={() => router.back()} />
        <KuponiLoading title="טוען את תוכנית ההזמנות" subtitle="בודק את הקישור וההתקדמות שלך" />
      </SafeAreaView>
    );
  }

  if (!status) {
    return (
      <SafeAreaView edges={[]} style={[styles.safeArea, { backgroundColor: theme.background }]}>
        <Header title="הזמנת חברים" showBack onBack={() => router.back()} />
        <View style={styles.center}>
          <Text style={[styles.muted, { color: theme.textMuted }]}>
            ההזמנות אינן פתוחות בחשבון הזה כרגע.
          </Text>
          <Pressable
            onPress={() => router.push("/referral-program")}
            style={{ marginTop: 16 }}
          >
            <Text style={[styles.muted, { color: theme.primary }]}>
              רוצה להצטרף לתוכנית השותפים? לחצו כאן
            </Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const link = referralUrl(APP_BASE_URL, status.code);

  return (
    <SafeAreaView edges={[]} style={[styles.safeArea, { backgroundColor: theme.background }]}>
      <Header title="הזמנת חברים" showBack onBack={() => router.back()} />
      <ScrollView contentContainerStyle={[styles.content, contentStyle]}>
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}>
          <View
            style={styles.mascotInvite}
            accessible
            accessibilityLabel="קופוני מזמין חברים לקבל קופון"
          >
            <Kuponi
              state="talking"
              size="medium"
            />
          </View>
          <Text style={[styles.label, { color: theme.textMuted }]}>הקוד שלך</Text>
          <Text style={[styles.code, { color: theme.text }]}>{status.code}</Text>
          <Text style={[styles.link, { color: theme.textMuted }]} numberOfLines={1}>
            {link}
          </Text>

          <Pressable
            style={[styles.primaryButton, { backgroundColor: theme.primary }]}
            onPress={() =>
              Share.share({ message: referralShareMessage(APP_BASE_URL, status.code) }).catch(
                () => {},
              )
            }
          >
            <Share2 size={18} color="#fff" />
            <Text style={styles.primaryButtonText}>שיתוף הקישור</Text>
          </Pressable>

          <Pressable
            style={styles.secondaryButton}
            onPress={async () => {
              // The copy is a write to the clipboard and can fail (no clipboard
              // access, a locked-down web context). It used to fail silently,
              // with the toast never shown and nothing said either way.
              try {
                await Clipboard.setStringAsync(link);
                notify.success("הקישור הועתק");
              } catch {
                notify.error("ההעתקה נכשלה. אפשר לסמן ולהעתיק ידנית.");
              }
            }}
          >
            <Copy size={16} color={theme.textMuted} />
            <Text style={[styles.secondaryButtonText, { color: theme.textMuted }]}>העתקה</Text>
          </Pressable>
        </View>

      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  content: { padding: 16, gap: 16 },
  card: { borderRadius: radii.lg, borderWidth: StyleSheet.hairlineWidth, padding: 20, gap: 8, ...shadows.card },
  mascotInvite: { alignItems: "center", marginBottom: 4 },
  label: { fontFamily: fonts.body, fontSize: 13 },
  code: { fontFamily: fonts.display, fontSize: 34, letterSpacing: 4, textAlign: "center" },
  link: { fontFamily: fonts.body, fontSize: 12, textAlign: "center", marginBottom: 8 },
  muted: { fontFamily: fonts.body, fontSize: 15, textAlign: "center" },
  primaryButton: {
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: radii.md,
    paddingVertical: 14,
  },
  primaryButtonText: { fontFamily: fonts.bodyBold, fontSize: 16, color: "#fff" },
  secondaryButton: {
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
  },
  secondaryButtonText: { fontFamily: fonts.body, fontSize: 14 },
});
