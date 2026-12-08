import React from "react";
import { Linking, Modal, StyleSheet, View } from 'react-native';
import { Button } from "@/components/ui/button";
import { useAppTheme } from "@/contexts/ThemeContext";
import { useAppVersionGate } from "@/hooks/useAppVersionGate";
import { fonts } from "@/lib/theme";
import { AppText as Text } from '@/components/AppText';

/**
 * Asks for a store update. "Required" has no way out; "optional" can be
 * dismissed and stays quiet for a few days (see `appVersionGate.ts`).
 */
export function UpdateGate() {
  const { theme } = useAppTheme();
  const { level, storeUrl, snooze } = useAppVersionGate();

  if (level === "none" || !storeUrl) return null;
  const required = level === "required";

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      onRequestClose={required ? undefined : snooze}
    >
      <View style={styles.scrim}>
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={[styles.title, { color: theme.text }]}>
            {required ? "צריך לעדכן את האפליקציה" : "יש גרסה חדשה"}
          </Text>
          <Text style={[styles.body, { color: theme.textSubtle }]}>
            {required ? "הגרסה שלך ישנה מדי כדי להמשיך." : "עדכון קצר ותקבל את השיפורים האחרונים."}
          </Text>
          <Button title="עדכון" onPress={() => void Linking.openURL(storeUrl)} />
          {required ? null : <Button title="אחר כך" variant="ghost" onPress={snooze} />}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    alignItems: "center",
    justifyContent: "center",
    padding: 28,
  },
  card: {
    width: "100%",
    maxWidth: 360,
    borderRadius: 24,
    borderWidth: 1,
    padding: 24,
    gap: 12,
  },
  title: { fontFamily: fonts.display, fontSize: 22, textAlign: "center" },
  body: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22, textAlign: "center", marginBottom: 8 },
});
