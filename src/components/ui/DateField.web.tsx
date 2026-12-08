import React from "react";
import { StyleSheet, Pressable, View } from 'react-native';
import { Calendar } from "lucide-react-native";
import { useAppTheme } from "@/contexts/ThemeContext";
import { fonts, radii } from "@/lib/theme";
import type { DateFieldProps } from "./DateField";
import { AppText as Text } from '@/components/AppText';

function toIsoDay(date: Date) {
  // Local getters, not toISOString(): the UTC shift would roll the day back for
  // Israel-time midnight picks.
  const m = `${date.getMonth() + 1}`.padStart(2, "0");
  const d = `${date.getDate()}`.padStart(2, "0");
  return `${date.getFullYear()}-${m}-${d}`;
}

/**
 * Web variant of `DateField`: `@react-native-community/datetimepicker` has no
 * web support, so the tap target is the browser's native
 * `<input type="date">` calendar instead. Storage stays `YYYY-MM-DD`, exactly
 * like the native variant, and the browser renders the day/month order for the
 * device locale (MM/DD/YYYY for US, DD/MM/YYYY elsewhere).
 */
export function DateField({
  label,
  value,
  onChange,
  placeholder = "בחירת תאריך",
  helperText,
  error,
  minimumDate,
}: DateFieldProps) {
  const { theme } = useAppTheme();
  const inputRef = React.useRef<HTMLInputElement | null>(null);

  const selected = /^\d{4}-\d{2}-\d{2}$/.test(value.trim()) ? value.trim() : "";

  return (
    <View style={styles.container}>
      {label ? (
        <Text maxFontSizeMultiplier={1.35} style={[styles.label, { color: theme.label }]}>{label}</Text>
      ) : null}

      <View
        style={[
          styles.field,
          {
            backgroundColor: theme.inputBg,
            borderColor: error ? theme.danger : theme.inputBorder,
          },
        ]}
      >
        <Pressable
          onPress={() => inputRef.current?.showPicker?.()}
          accessibilityRole="button"
          accessibilityLabel={label || placeholder}
          style={[styles.iconBtn, { backgroundColor: theme.primary }]}
        >
          <Calendar size={16} color="#ffffff" />
        </Pressable>

        {React.createElement("input", {
          ref: inputRef,
          type: "date",
          "aria-label": label || placeholder,
          value: selected,
          min: minimumDate ? toIsoDay(minimumDate) : undefined,
          onChange: (event: React.ChangeEvent<HTMLInputElement>) =>
            onChange(event.target.value),
          style: {
            flex: 1,
            fontSize: 15,
            fontFamily: "inherit",
            color: selected ? theme.text : theme.textSubtle,
            backgroundColor: "transparent",
            borderWidth: 0,
            outline: "none",
            padding: 0,
            direction: "ltr",
            textAlign: "right",
          },
        })}
      </View>

      {error ? (
        <Text maxFontSizeMultiplier={1.35} style={[styles.errorText, { color: theme.danger }]}>{error}</Text>
      ) : helperText ? (
        <Text maxFontSizeMultiplier={1.35} style={[styles.helperText, { color: theme.textMuted }]}>
          {helperText}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginBottom: 14,
    width: "100%",
  },
  label: {
    fontFamily: fonts.bodyMedium,
    fontSize: 13,
    fontWeight: "600",
    marginBottom: 6,
    textAlign: "right",
  },
  field: {
    // row-reverse: the calendar button sits on the left edge in this RTL layout,
    // matching the eye button in `Input`.
    flexDirection: "row-reverse",
    alignItems: "center",
    borderRadius: radii.lg,
    borderWidth: 1,
    paddingHorizontal: 10,
    minHeight: 46,
    paddingVertical: 8,
    gap: 10,
  },
  iconBtn: {
    width: 30,
    height: 30,
    borderRadius: radii.md,
    alignItems: "center",
    justifyContent: "center",
  },
  errorText: {
    fontSize: 12,
    marginTop: 4,
    textAlign: "right",
    fontWeight: "500",
  },
  helperText: {
    fontSize: 12,
    marginTop: 4,
    textAlign: "right",
  },
});
