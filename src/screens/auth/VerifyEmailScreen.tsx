import { useState } from "react";
import { KeyboardAvoidingView, Platform, StyleSheet, Pressable, View } from 'react-native';
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { MailCheck } from "lucide-react-native";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useAppTheme } from "@/contexts/ThemeContext";
import { Button } from "@/components/ui/button";
import { fonts, palette, radii } from "@/lib/theme";
import { notify } from "@/lib/notify";
import { logActivity } from "@/lib/activityLog";
import { takePendingPassword } from "@/lib/pendingPassword";
import { AppText as Text, AppTextInput as TextInput } from '@/components/AppText';

const CODE_LENGTH = 6;

export function VerifyEmailScreen() {
  const router = useRouter();
  const { refreshUser } = useAuth();
  const { theme } = useAppTheme();
  const { email } = useLocalSearchParams<{ email?: string }>();
  const address = (email || "").trim().toLowerCase();

  const [code, setCode] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onChange = (value: string) => {
    setCode(value.replace(/\D/g, "").slice(0, CODE_LENGTH));
    setError(null);
  };

  const verify = async (token = code) => {
    if (token.length !== CODE_LENGTH || verifying) return;
    setVerifying(true);
    try {
      // "email" rather than "signup": it accepts a code minted by either the
      // signup link or the magic link the resend button asks for, and both
      // confirm the address.
      const { error: otpError } = await supabase.auth.verifyOtp({
        email: address,
        token,
        type: "email",
      });
      if (otpError) throw otpError;

      logActivity("login_success", { metadata: { via: "email_code" } });
      // The address is proven only now, so only now does it get a password.
      const password = takePendingPassword(address);
      const { error: passwordError } = password
        ? await supabase.auth.updateUser({ password })
        : { error: new Error("no pending password") };
      await refreshUser();
      if (passwordError) {
        notify.success("המייל אומת", "נשאר רק לבחור סיסמה לחשבון");
        router.replace("/(auth)/reset-password");
        return;
      }
      router.replace("/(tabs)");
    } catch {
      setError("הקוד שגוי או שפג תוקפו. אפשר לבקש קוד חדש.");
      setCode("");
    } finally {
      setVerifying(false);
    }
  };

  const resend = async () => {
    if (resending || !address) return;
    setResending(true);
    try {
      const { error: sendError } = await supabase.functions.invoke(
        "send-verification-code",
        { body: { mode: "resend", email: address } }
      );
      if (sendError) throw sendError;
      setError(null);
      notify.success("שלחנו קוד חדש", "בדקו את תיבת המייל");
    } catch {
      notify.error("לא הצלחנו לשלוח קוד", "נסו שוב בעוד רגע");
    } finally {
      setResending(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <View style={styles.content}>
          <View style={[styles.icon, { backgroundColor: theme.primaryTint }]}>
            <MailCheck size={42} color={theme.primary} />
          </View>

          <Text style={[styles.title, { color: theme.text }]}>הזינו את הקוד</Text>
          <Text style={[styles.body, { color: theme.textMuted }]}>
            שלחנו קוד בן {CODE_LENGTH} ספרות ל־{address || "כתובת המייל שלכם"}. הקופון מחכה ויישמר
            מיד אחרי האישור.
          </Text>

          <TextInput
            style={[
              styles.codeInput,
              {
                borderColor: error ? theme.danger : theme.inputBorder,
                backgroundColor: theme.card,
                color: theme.text,
              },
            ]}
            value={code}
            onChangeText={onChange}
            onSubmitEditing={() => verify()}
            keyboardType="number-pad"
            inputMode="numeric"
            textContentType="oneTimeCode"
            autoComplete="one-time-code"
            autoFocus={Platform.OS === "web"}
            maxLength={CODE_LENGTH}
            placeholder="------"
            placeholderTextColor={theme.textSubtle}
            accessibilityLabel="קוד אימות"
          />

          {error ? (
            <Text accessibilityRole="alert" style={[styles.error, { color: theme.danger }]}>
              {error}
            </Text>
          ) : null}

          <Button
            title="אישור"
            onPress={() => verify()}
            disabled={code.length !== CODE_LENGTH || verifying}
            loading={verifying}
            size="lg"
            style={styles.button}
          />

          <Pressable
            onPress={resend}
            disabled={resending}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="שליחת קוד חדש"
          >
            <Text style={[styles.link, { color: theme.primary }]}>
              {resending ? "שולח…" : "לא הגיע? שליחת קוד חדש"}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => router.replace("/(auth)/login")}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="חזרה להתחברות"
          >
            <Text style={[styles.secondaryLink, { color: theme.textMuted }]}>חזרה להתחברות</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  content: { flex: 1, padding: 24, alignItems: "center", justifyContent: "center", gap: 16 },
  icon: { width: 82, height: 82, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  title: { fontFamily: fonts.display, fontWeight: "700", fontSize: 28, textAlign: "center", writingDirection: "rtl" },
  body: { maxWidth: 380, fontFamily: fonts.body, fontSize: 16, lineHeight: 25, textAlign: "center", writingDirection: "rtl" },
  codeInput: {
    width: "100%",
    maxWidth: 280,
    height: 62,
    borderRadius: radii.md,
    borderWidth: 1,
    fontFamily: fonts.bodyBold,
    fontSize: 30,
    letterSpacing: 10,
    textAlign: "center",
    marginTop: 4,
    fontVariant: ["tabular-nums"],
  },
  error: { fontFamily: fonts.body, fontSize: 13, textAlign: "center", writingDirection: "rtl" },
  button: { width: "100%", maxWidth: 380, marginTop: 4 },
  link: { fontFamily: fonts.bodyBold, fontSize: 14, textAlign: "center" },
  secondaryLink: { fontFamily: fonts.body, fontSize: 13, textAlign: "center" },
});
