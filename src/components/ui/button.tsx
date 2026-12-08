import React from "react";
import { ActivityIndicator, StyleSheet, ViewStyle, TextStyle, Platform } from 'react-native';
import { PressableScale } from "./PressableScale";
import * as Haptics from "expo-haptics";
import { useAppTheme } from "@/contexts/ThemeContext";
import { fonts, radii, shadows } from "@/lib/theme";
import { rowStart } from "@/lib/rtl";
import { AppText as Text } from '@/components/AppText';

type ButtonVariant = "primary" | "secondary" | "outline" | "ghost" | "danger" | "warning";
type ButtonSize = "sm" | "md" | "lg";

type ButtonProps = {
  title: string;
  onPress: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  disabled?: boolean;
  loading?: boolean;
  icon?: React.ReactNode;
  style?: ViewStyle;
  textStyle?: TextStyle;
  testID?: string;
};

export function Button({
  title,
  onPress,
  variant = "primary",
  size = "md",
  disabled = false,
  loading = false,
  icon,
  style,
  textStyle,
  testID,
}: ButtonProps) {
  const { theme } = useAppTheme();

  const handlePress = () => {
    if (disabled || loading) return;
    if (Platform.OS !== "web") {
      Haptics.selectionAsync().catch(() => {});
    }
    onPress();
  };

  const getBackgroundColor = () => {
    if (disabled) return theme.surfaceAlt;
    switch (variant) {
      case "primary":
        return theme.primary;
      case "secondary":
        return theme.secondary;
      case "danger":
        return theme.danger;
      case "warning":
        return theme.warning;
      case "outline":
        return theme.card;
      case "ghost":
        return "transparent";
    }
  };

  const getTextColor = () => {
    if (disabled) return theme.textSubtle;
    switch (variant) {
      case "primary":
      case "danger":
        return "#ffffff";
      case "secondary":
      case "warning":
        return theme.text;
      case "outline":
        return theme.label;
      case "ghost":
        return theme.textMuted;
    }
  };

  const getPadding = () => {
    switch (size) {
      case "sm":
        return { minHeight: 44, paddingVertical: 8, paddingHorizontal: 16, borderRadius: radii.md };
      case "lg":
        return { minHeight: 48, paddingVertical: 12, paddingHorizontal: 24, borderRadius: radii.lg };
      case "md":
      default:
        return { minHeight: 46, paddingVertical: 10, paddingHorizontal: 18, borderRadius: radii.lg };
    }
  };

  const getFontSize = () => {
    switch (size) {
      case "sm":
        return 12.5;
      case "lg":
        return 15;
      case "md":
      default:
        return 14;
    }
  };

  return (
    // PressableScale gives every Button the house press: a small dip that
    // springs back, instead of TouchableOpacity's flat fade. Buttons are
    // small targets, so they dip slightly deeper than cards (0.96 vs 0.97).
    <PressableScale
      testID={testID}
      scaleTo={0.96}
      onPress={handlePress}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      style={[
        styles.base,
        getPadding(),
        {
          backgroundColor: getBackgroundColor(),
          borderColor: variant === "outline" ? theme.inputBorder : "transparent",
          borderWidth: variant === "outline" ? 1 : 0,
        },
        variant === "primary" && !disabled ? shadows.brand : null,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={getTextColor()} size="small" />
      ) : (
        <>
          <Text
            maxFontSizeMultiplier={1.35}
            style={[
              styles.text,
              {
                color: getTextColor(),
                fontSize: getFontSize(),
              },
              textStyle,
            ]}
          >
            {title}
          </Text>
          {icon ? <>{icon}</> : null}
        </>
      )}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  base: {
    flexDirection: rowStart,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  text: {
    fontFamily: fonts.bodyBold,
    fontWeight: "700",
    textAlign: "center",
  },
});
