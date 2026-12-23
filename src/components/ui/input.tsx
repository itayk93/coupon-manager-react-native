import React, { useState } from "react";
import { View, StyleSheet, Pressable, TextInputProps, ViewStyle } from 'react-native';
import { Eye, EyeOff } from "lucide-react-native";
import { useAppTheme } from "@/contexts/ThemeContext";
import { fonts, radii } from "@/lib/theme";
import { rowStart } from "@/lib/rtl";
import { AppTextInput as TextInput, AppText as Text } from '@/components/AppText';

type InputProps = TextInputProps & {
  label?: string;
  error?: string;
  helperText?: string;
  icon?: React.ReactNode;
  containerStyle?: ViewStyle;
  isPassword?: boolean;
};

export function Input({
  label,
  error,
  helperText,
  icon,
  containerStyle,
  isPassword = false,
  secureTextEntry,
  style,
  onFocus: onFocusProp,
  onBlur: onBlurProp,
  ...rest
}: InputProps) {
  const { theme } = useAppTheme();
  const [showPassword, setShowPassword] = useState(false);
  const [isFocused, setIsFocused] = useState(false);

  return (
    <View style={[styles.container, containerStyle]}>
      {label ? (
        <Text maxFontSizeMultiplier={1.35} style={[styles.label, { color: theme.label, textAlign: "right" }]}>
          {label}
        </Text>
      ) : null}

      <View
        style={[
          styles.inputWrapper,
          {
            backgroundColor: theme.inputBg,
            borderColor: error
              ? theme.danger
              : isFocused
              ? theme.primary
              : theme.inputBorder,
          },
        ]}
      >
        {/* Reversed row: a field's own icon lands on the right, where Hebrew
            begins; the eye is last and lands on the left, as an action on the
            field rather than a label for it. */}
        {icon}

        <TextInput
          {...rest}
          accessibilityLabel={rest.accessibilityLabel ?? label}
          maxFontSizeMultiplier={1.35}
          secureTextEntry={isPassword ? !showPassword : secureTextEntry}
          placeholderTextColor={theme.textSubtle}
          onFocus={(event) => {
            setIsFocused(true);
            onFocusProp?.(event);
          }}
          onBlur={(event) => {
            setIsFocused(false);
            onBlurProp?.(event);
          }}
          style={[
            styles.input,
            {
              color: theme.text,
              textAlign: "right",
            },
            style,
          ]}
        />

        {isPassword ? (
          <Pressable
            onPress={() => setShowPassword(!showPassword)}
            hitSlop={10}
            style={styles.eyeButton}
            accessibilityRole="button"
            accessibilityLabel={
              showPassword ? `הסתרת ${label || "הסיסמה"}` : `הצגת ${label || "הסיסמה"}`
            }
          >
            {showPassword ? (
              <EyeOff size={18} color={theme.textMuted} />
            ) : (
              <Eye size={18} color={theme.textMuted} />
            )}
          </Pressable>
        ) : null}
      </View>

      {error ? (
        <Text accessibilityRole="alert" maxFontSizeMultiplier={1.35} style={[styles.errorText, { color: theme.danger }]}>{error}</Text>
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
  },
  inputWrapper: {
    flexDirection: rowStart,
    alignItems: "center",
    // Spaces whichever of the icon and the eye are present, from whichever
    // side the reversed row puts them on.
    gap: 8,
    overflow: "hidden",
    borderRadius: radii.lg,
    borderWidth: 1,
    paddingHorizontal: 14,
    minHeight: 46,
    paddingVertical: 4,
  },
  input: {
    flex: 1,
    minWidth: 0,
    fontFamily: fonts.body,
    fontSize: 15,
    paddingVertical: 6,
  },
  eyeButton: {
    padding: 6,
  },
  errorText: {
    fontFamily: fonts.bodyMedium,
    fontSize: 12,
    marginTop: 4,
    textAlign: "right",
    fontWeight: "500",
  },
  helperText: {
    fontFamily: fonts.body,
    fontSize: 12,
    marginTop: 4,
    textAlign: "right",
  },
});
