import React, { useState } from "react";
import { View, StyleSheet, ScrollView, KeyboardAvoidingView, Platform } from 'react-native';
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { AlertCircle, Send } from "lucide-react-native";
import { Header } from "@/components/ui/Header";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { useAppTheme } from "@/contexts/ThemeContext";
import { useContentStyle } from "@/hooks/useResponsive";
import { fonts, radii, shadows } from "@/lib/theme";
import { notify } from "@/lib/notify";
import { supabase } from "@/integrations/supabase/client";
import { AppText as Text, AppTextInput as TextInput } from '@/components/AppText';

export function IssuesScreen() {
  const router = useRouter();
  const { theme } = useAppTheme();
  const contentStyle = useContentStyle("reading");
  const { user } = useAuth();

  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async () => {
    if (!subject.trim() || !description.trim()) {
      notify.error("יש למלא נושא ותיאור לפני השליחה");
      return;
    }
    setLoading(true);

    try {
      const { data, error } = await supabase.functions.invoke("send-emails", {
        body: {
          mode: "issue_report",
          subject: subject.trim(),
          details: description.trim(),
          email: user?.email || "",
          page_url: "app:/issues",
        },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      notify.success("הפנייה נשלחה בהצלחה");
      router.back();
    } catch (e: any) {
      notify.error("שגיאה בשליחת הפנייה", e.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView edges={[]} style={[styles.safeArea, { backgroundColor: theme.background }]}>
      <Header title="דיווח על תקלה" showBack onBack={() => router.back()} />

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
            { backgroundColor: theme.card, borderColor: theme.cardBorder },
          ]}
        >
          <View style={styles.headerBox}>
            <AlertCircle size={28} color={theme.primary} />
            <Text style={[styles.title, { color: theme.text }]}>
              נתקלת בבעיה? אנחנו כאן לעזור
            </Text>
            <Text style={[styles.subtitle, { color: theme.textMuted }]}>
              תאר את התקלה ונעשה הכל כדי לפתור אותה במהירות
            </Text>
          </View>

          <Input
            label="נושא הפנייה *"
            placeholder="למשל: בעיה בסריקת ברקוד…"
            value={subject}
            onChangeText={setSubject}
          />

          <Text style={[styles.label, { color: theme.text }]}>
            תיאור מפורט של התקלה *
          </Text>
          <TextInput
            multiline
            numberOfLines={6}
            accessibilityLabel="תיאור מפורט של התקלה"
            placeholder="פרט מה קרה, באיזה שלב, ומה הציפייה…"
            placeholderTextColor={theme.textMuted}
            value={description}
            onChangeText={setDescription}
            style={[
              styles.textArea,
              {
                backgroundColor: theme.inputBg,
                borderColor: theme.border,
                color: theme.text,
              },
            ]}
          />

          <Button
            title="שלח דיווח לצוות"
            onPress={handleSubmit}
            loading={loading}
            icon={<Send size={16} color="#ffffff" />}
            style={{ marginTop: 16 }}
          />
        </View>
        </ScrollView>
      </KeyboardAvoidingView>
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
    padding: 20,
    borderWidth: 1,
  },
  headerBox: {
    alignItems: "center",
    marginBottom: 20,
    gap: 6,
  },
  title: {
    fontFamily: fonts.display,
    fontSize: 18,
    fontWeight: "700",
    textAlign: "center",
  },
  subtitle: {
    fontFamily: fonts.body,
    fontSize: 13,
    textAlign: "center",
  },
  label: {
    fontFamily: fonts.bodyBold,
    fontSize: 14,
    fontWeight: "600",
    marginBottom: 6,
    textAlign: "right",
  },
  textArea: {
    fontFamily: fonts.body,
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    height: 140,
    textAlignVertical: "top",
    textAlign: "right",
    fontSize: 14,
    lineHeight: 20,
  },
});
