import React, { useState } from "react";
import { View, StyleSheet, Pressable, KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import * as Linking from "expo-linking";
import { Mail } from "lucide-react-native";
import { BrandMark } from "@/components/ui/BrandMark";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useAppTheme } from "@/contexts/ThemeContext";
import { useContentStyle } from "@/hooks/useResponsive";
import { fonts, radii, shadows } from "@/lib/theme";
import { rowStart } from "@/lib/rtl";
import { notify } from "@/lib/notify";
import { AppText as Text } from '@/components/AppText';

// Where the recovery link in the email lands. Without it Supabase falls back to
// the project's Site URL, which drops the user on the home screen already
// signed in and with no way to actually pick a new password.
const WEB_APP_ORIGIN = "https://coupons.itaykarkason.com";

export function ForgotPasswordScreen() {
  const router = useRouter();
  const { theme } = useAppTheme();
  const contentStyle = useContentStyle("reading");
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  const handleReset = async () => {
    if (!email.trim() || !/\S+@\S+\.\S+/.test(email)) {
      setError("יש להזין כתובת אימייל תקינה");
      return;
    }
    setError("");
    setLoading(true);

    try {
      // Native included: the link is opened from a mail client, so it has to
      // resolve to the web app rather than to a custom scheme.
      const redirectTo =
        Platform.OS === "web"
          ? Linking.createURL("reset-password")
          : `${WEB_APP_ORIGIN}/reset-password`;

      // Not resetPasswordForEmail(): that goes out on Supabase's built-in
      // SMTP, whose quota is a couple of messages an hour for the whole
      // project. The function below generates the same recovery link and sends
      // it through Brevo, like the rest of the mail this app sends.
      const { error: resetError } = await supabase.functions.invoke(
        "send-password-reset",
        { body: { email: email.trim().toLowerCase(), redirectTo } }
      );
      if (resetError) throw resetError;

      setSent(true);
    } catch (err: any) {
      notify.error("שגיאה בשחזור סיסמה", err.message || "לא הצלחנו לשלוח הוראות שחזור");
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: theme.background }]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={styles.keyboardView}
      >
        <ScrollView
          contentContainerStyle={[styles.scrollContent, contentStyle]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.brand}>
            <BrandMark width={280} />
          </View>

          <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}>
            <View style={[styles.cardRule, { backgroundColor: theme.primary }]} />

            <Text style={[styles.title, { color: theme.text }]}>שחזור סיסמה</Text>
            <Text style={[styles.subtitle, { color: theme.textMuted }]}>
              {sent
                ? "שלחנו לכם קישור לאיפוס הסיסמה"
                : "הזינו את האימייל ונשלח קישור לאיפוס"}
            </Text>

            {sent ? (
              <Button
                title="חזרה להתחברות"
                onPress={() => router.push("/(auth)/login")}
                size="lg"
                style={styles.submit}
              />
            ) : (
              <>
                <Input
                  label="אימייל"
                  placeholder="you@example.com"
                  keyboardType="email-address"
                  inputMode="email"
                  autoCapitalize="none"
                  autoCorrect={false}
                  spellCheck={false}
                  autoComplete="email"
                  value={email}
                  onChangeText={setEmail}
                  error={error}
                  icon={<Mail size={18} color={theme.textSubtle} />}
                />

                <Button
                  title="שליחת קישור"
                  onPress={handleReset}
                  disabled={loading}
                  loading={loading}
                  size="lg"
                  style={styles.submit}
                />
              </>
            )}

            <View style={styles.footerRow}>
              <Pressable
                onPress={() => router.back()}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="חזרה"
              >
                <Text style={[styles.link, { color: theme.primary }]}>חזרה</Text>
              </Pressable>
              <Text style={[styles.footerText, { color: theme.textMuted }]}>נזכרתם בסיסמה?</Text>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  keyboardView: { flex: 1 },
  scrollContent: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: 16,
    paddingVertical: 32,
  },
  brand: { alignItems: "center", gap: 10, marginBottom: 28 },
  card: {
    width: "100%",
    maxWidth: 420,
    alignSelf: "center",
    borderRadius: radii.sheet,
    borderWidth: 1,
    paddingHorizontal: 28,
    paddingVertical: 32,
    overflow: "hidden",
    ...shadows.lifted,
  },
  cardRule: { position: "absolute", top: 0, left: 0, right: 0, height: 3 },
  title: {
    fontFamily: fonts.display,
    fontSize: 24,
    fontWeight: "700",
    textAlign: "center",
    marginBottom: 4,
  },
  subtitle: {
    fontFamily: fonts.body,
    fontSize: 14,
    textAlign: "center",
    marginBottom: 24,
  },
  submit: {
    width: "100%",
  },
  link: { fontFamily: fonts.bodyBold, fontSize: 13, fontWeight: "600" },
  footerRow: {
    flexDirection: rowStart,
    justifyContent: "center",
    alignItems: "center",
    marginTop: 22,
    gap: 4,
  },
  footerText: { fontFamily: fonts.body, fontSize: 13 },
});
