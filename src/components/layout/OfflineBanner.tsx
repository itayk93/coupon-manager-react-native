import React from "react";
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "@/contexts/AuthContext";
import { useOnline } from "@/hooks/useOnline";
import { usePendingOps } from "@/hooks/usePendingOps";
import { notify } from "@/lib/notify";
import { describeFailedOp, waitingText } from "@/lib/pendingOpsText";
import { finishPendingOp } from "@/lib/pendingOps";
import { fonts } from "@/lib/theme";
import { AppText as Text } from '@/components/AppText';

export function OfflineBanner() {
  const online = useOnline();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const pending = usePendingOps();
  const failed = pending.find((op) => op.failed);
  const waiting = pending.filter((op) => !op.failed).length;
  if (online && !failed && !waiting) return null;

  const showFailed = () => {
    if (!failed || !user) return;
    notify.confirm("פעולה שלא נשמרה", describeFailedOp(failed), () => void finishPendingOp(user.id, failed.key), "הבנתי, להסיר");
  };
  const text = failed ? "פעולה אחת לא נשמרה. לפרטים" : waitingText(online, waiting);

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
      <Pressable
        disabled={!failed}
        onPress={showFailed}
        accessibilityRole={failed ? "button" : undefined}
        hitSlop={10}
      >
        <Text
          style={{
            color: "#202125",
            fontFamily: fonts.body,
            fontSize: 13,
            textAlign: "center",
            textDecorationLine: failed ? "underline" : "none",
          }}
        >
          {text}
        </Text>
      </Pressable>
    </View>
  );
}
