import React from "react";
import { Text as NativeText, TextInput as NativeTextInput, type TextInputProps, type TextProps } from "react-native";

export function AppText({ maxFontSizeMultiplier = 1.35, ...props }: TextProps) {
  return <NativeText maxFontSizeMultiplier={maxFontSizeMultiplier} {...props} />;
}

export const AppTextInput = React.forwardRef<React.ElementRef<typeof NativeTextInput>, TextInputProps>(
  ({ maxFontSizeMultiplier = 1.35, ...props }, ref) => (
    <NativeTextInput ref={ref} maxFontSizeMultiplier={maxFontSizeMultiplier} {...props} />
  )
);
AppTextInput.displayName = "AppTextInput";
