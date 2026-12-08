import React from "react";
import { Text as NativeText, TextInput as NativeTextInput, type TextInputProps, type TextProps } from "react-native";

export function AppText({ maxFontSizeMultiplier = 1.35, ...props }: TextProps) {
  return <NativeText maxFontSizeMultiplier={maxFontSizeMultiplier} {...props} />;
}

export function AppTextInput({ maxFontSizeMultiplier = 1.35, ...props }: TextInputProps) {
  return <NativeTextInput maxFontSizeMultiplier={maxFontSizeMultiplier} {...props} />;
}
