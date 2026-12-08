import React from "react";
import { View } from 'react-native';
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useOnline } from "@/hooks/useOnline";
import { fonts } from "@/lib/theme";
import { AppText as Text } from '@/components/AppText';

export function OfflineBanner() {
  const online = useOnline();
  const insets = useSafeAreaInsets();
  if (online) return null;
  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={{
        backgroundColor: "#FFF4CF",
        paddingTop: insets.top + 6,
        paddingBottom: 6,
        paddingHorizontal: 12,
        alignItems: "center",
      }}
    >
      <Text
        style={{
          color: "#202125",
          fontFamily: fonts.body,
          fontSize: 13,
          textAlign: "center",
        }}
      >
        אין חיבור. חלק מהפעולות לא יעבדו.
      </Text>
    </View>
  );
}
