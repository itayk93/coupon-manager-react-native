import { MIN_PASSWORD_LENGTH } from "@/lib/passwordPolicy";
import React, { useState } from "react";
import { View, StyleSheet, Pressable, KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Mail, Lock, User } from "lucide-react-native";
import { BrandMark } from "@/components/ui/BrandMark";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useAppTheme } from "@/contexts/ThemeContext";
import { useContentStyle } from "@/hooks/useResponsive";
import { fonts, radii, shadows } from "@/lib/theme";
import { rowStart } from "@/lib/rtl";
import { AppSwitch } from "@/components/ui/AppSwitch";
import { notify } from "@/lib/notify";
import { logActivity } from "@/lib/activityLog";
import { rememberPendingPassword } from "@/lib/pendingPassword";
import { AppText as Text } from '@/components/AppText';

export function RegisterScreen() {
  const router = useRouter();
  const { theme } = useAppTheme();
  const contentStyle = useContentStyle("reading");

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [agreeTerms, setAgreeTerms] = useState(false);
  const [newsletterOptIn, setNewsletterOptIn] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const validate = () => {
    const errs: Record<string, string> = {};
    if (!firstName.trim()) errs.firstName = "יש להזין שם פרטי";
    if (!lastName.trim()) errs.lastName = "יש להזין שם משפחה";
    if (!email.trim()) {
      errs.email = "יש להזין כתובת אימייל";
    } else if (!/\S+@\S+\.\S+/.test(email)) {
      errs.email = "כתובת אימייל לא תקינה";
    }
    if (!password || password.length < MIN_PASSWORD_LENGTH) {
      errs.password = `סיסמה חייבת להכיל לפחות ${MIN_PASSWORD_LENGTH} תווים`;
    }
    if (password !== confirmPassword) {
      errs.confirmPassword = "הסיסמאות אינן תואמות";
    }
    if (!agreeTerms) {
      errs.terms = "יש לאשר את תנאי השימוש";
    }
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleRegister = async () => {
    if (loading) return;
    if (!validate()) return;
    setLoading(true);

    try {
      const normalizedEmail = email.trim().toLowerCase();

      // Not signUp(): that mails Supabase's own confirmation link on the
      // built-in SMTP, whose quota is a couple of messages an hour for the
      // whole project. The function below creates the same unconfirmed user
      // and sends the six-digit code through Brevo, like the rest of our mail.
      // The password stays here until the code is verified; see pendingPassword.
      const { data, error: sendError } = await supabase.functions.invoke(
        "send-verification-code",
        {
          body: {
            mode: "signup",
            email: normalizedEmail,
            firstName: firstName.trim(),
            lastName: lastName.trim(),
            newsletterSubscription: newsletterOptIn,
          },
        }
      );

      if (sendError) {
        const detail = (sendError as any).context?.json
          ? await (sendError as any).context.json().catch(() => null)
          : null;
        const code = detail?.error ?? data?.error;
        throw new Error(
          code === "EMAIL_TAKEN"
            ? "כבר קיים חשבון עם האימייל הזה. התחברו בשיטה הקיימת וקשרו שיטה נוספת מהפרופיל."
            : "לא הצלחנו לשלוח את קוד האימות. נסו שוב בעוד רגע."
        );
      }

      rememberPendingPassword(normalizedEmail, password);
      logActivity("register_success", { metadata: { needs_verification: true } });

      router.replace({
        pathname: "/(auth)/onboarding",
        params: { pendingVerification: normalizedEmail },
      });
      return;
    } catch (err: any) {
      notify.error("שגיאה בהרשמה", err.message || "אירעה שגיאה בעת ההרשמה");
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

            <Text style={[styles.title, { color: theme.text }]}>יצירת חשבון</Text>
            <Text style={[styles.subtitle, { color: theme.textMuted }]}>
              חוסכים כסף כבר בדקה הראשונה
            </Text>

            <Input
              label="שם פרטי"
              placeholder="ישראל ישראלי"
              autoComplete="given-name"
              value={firstName}
              onChangeText={setFirstName}
              error={errors.firstName}
              icon={<User size={18} color={theme.textSubtle} />}
            />

            <Input
              label="שם משפחה"
              placeholder="ישראלי"
              autoComplete="family-name"
              value={lastName}
              onChangeText={setLastName}
              error={errors.lastName}
              icon={<User size={18} color={theme.textSubtle} />}
            />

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
              error={errors.email}
              icon={<Mail size={18} color={theme.textSubtle} />}
            />

            <Input
              label="סיסמה"
              isPassword
              autoComplete="new-password"
              value={password}
              onChangeText={setPassword}
              error={errors.password}
              icon={<Lock size={18} color={theme.textSubtle} />}
            />

            <Input
              label="אימות סיסמה"
              isPassword
              autoComplete="new-password"
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              returnKeyType="done"
              enablesReturnKeyAutomatically
              onSubmitEditing={() => void handleRegister()}
              error={errors.confirmPassword}
              icon={<Lock size={18} color={theme.textSubtle} />}
            />

            <View style={styles.termsRow}>
              <AppSwitch
                value={agreeTerms}
                onValueChange={(next) => {
                  setAgreeTerms(next);
                  if (next && errors.terms) {
                    setErrors((prev) => ({ ...prev, terms: "" }));
                  }
                }}
                accessibilityLabel="אני מאשר/ת את תנאי השימוש"
              />
              <Text style={[styles.termsText, { color: theme.textMuted }]}>
                אני מאשר/ת את תנאי השימוש
              </Text>
            </View>
            {errors.terms ? (
              <Text accessibilityRole="alert" style={[styles.termsError, { color: theme.danger }]}>
                {errors.terms}
              </Text>
            ) : null}

            <View style={styles.termsRow}>
              <AppSwitch
                value={newsletterOptIn}
                onValueChange={setNewsletterOptIn}
                accessibilityLabel="אני רוצה לקבל עדכונים והטבות באימייל"
              />
              <Text style={[styles.termsText, { color: theme.textMuted }]}>
                אני רוצה לקבל עדכונים והטבות באימייל (לא חובה)
              </Text>
            </View>

            <Button
              title="הרשמה"
              onPress={handleRegister}
              disabled={loading}
              loading={loading}
              size="lg"
              style={styles.submit}
            />

            <View style={styles.footerRow}>
              <Pressable
                onPress={() => router.push("/(auth)/login")}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="חזרה להתחברות"
              >
                <Text style={[styles.link, { color: theme.primary }]}>התחברות</Text>
              </Pressable>
              <Text style={[styles.footerText, { color: theme.textMuted }]}>כבר יש לכם חשבון?</Text>
            </View>
          </View>

          <Text style={[styles.legal, { color: theme.textSubtle }]}>
            מידע על השימוש בפרטים שלך מופיע ב
            <Text style={{ color: theme.primary }} onPress={() => router.push("/privacy")}>
              מדיניות הפרטיות
            </Text>
          </Text>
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
  termsRow: {
    flexDirection: rowStart,
    alignItems: "center",
    justifyContent: "flex-start",
    gap: 10,
    marginBottom: 14,
  },
  termsText: { fontFamily: fonts.body, fontSize: 13, flex: 1, textAlign: "right" },
  termsError: {
    fontFamily: fonts.body,
    fontSize: 12,
    textAlign: "right",
    marginTop: -8,
    marginBottom: 12,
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
  legal: {
    fontFamily: fonts.body,
    fontSize: 12,
    textAlign: "center",
    marginTop: 20,
  },
});
