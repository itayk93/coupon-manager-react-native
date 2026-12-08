import { useNativeDriver } from "@/lib/animation";
import React from "react";
import { Animated, Easing, Modal, StyleSheet, View, Pressable } from 'react-native';
import { useAppTheme } from "@/contexts/ThemeContext";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { fonts, radii, shadows } from "@/lib/theme";
import { rowStart } from "@/lib/rtl";
import { AppText as Text } from '@/components/AppText';

export type ConfirmRequest = {
  id: number;
  title: string;
  message: string;
  confirmText: string;
  destructive: boolean;
  onConfirm: () => void;
};

type Listener = (req: ConfirmRequest) => void;

let listener: Listener | null = null;
let nextId = 1;

/** Queue a confirm dialog. No-ops until the host is mounted. */
export function pushConfirm(
  title: string,
  message: string,
  onConfirm: () => void,
  confirmText = "אישור",
  destructive = true
) {
  listener?.({ id: nextId++, title, message, confirmText, destructive, onConfirm });
}

/**
 * RTL confirmation dialog.
 *
 * Replaces Alert.alert everywhere: the native dialog renders its buttons
 * left-to-right with English system labels ("OK"/"Cancel"), and is a silent
 * no-op on web.
 */
export function ConfirmHost() {
  const { theme } = useAppTheme();
  const reduceMotion = useReduceMotion();
  const [req, setReq] = React.useState<ConfirmRequest | null>(null);
  const anim = React.useRef(new Animated.Value(0)).current;

  React.useEffect(() => {
    listener = (next) => setReq(next);
    return () => {
      listener = null;
    };
  }, []);

  // Keep the last request (and the modal itself) alive through the exit
  // animation, otherwise the dialog is unmounted on the same frame it closes
  // and the fade-out never gets to play.
  const [shown, setShown] = React.useState<ConfirmRequest | null>(null);
  const [mounted, setMounted] = React.useState(false);

  React.useEffect(() => {
    if (req) {
      setShown(req);
      setMounted(true);
    }
    Animated.timing(anim, {
      toValue: req ? 1 : 0,
      duration: reduceMotion ? 0 : req ? 180 : 140,
      easing: Easing.out(Easing.cubic),
      useNativeDriver,
    }).start(({ finished }) => {
      if (finished && !req) setMounted(false);
    });
  }, [req, anim, reduceMotion]);

  const close = () => setReq(null);

  const accept = () => {
    const fn = req?.onConfirm;
    setReq(null);
    fn?.();
  };

  if (!mounted || !shown) return null;

  const accent = shown.destructive ? theme.danger : theme.primary;

  return (
    <Modal visible transparent animationType="none" onRequestClose={close}>
      <View style={styles.root} accessibilityViewIsModal>
        <Animated.View style={[styles.scrim, { opacity: anim }]}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={close}
            accessibilityRole="button"
            accessibilityLabel="סגירה"
          />
        </Animated.View>

        <Animated.View
          style={[
            styles.card,
            shadows.lifted,
            {
              backgroundColor: theme.card,
              opacity: anim,
              transform: [
                { scale: anim.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) },
              ],
            },
          ]}
        >
          <Text style={[styles.title, { color: theme.text }]}>{shown.title}</Text>
          <Text style={[styles.message, { color: theme.textMuted }]}>{shown.message}</Text>

          <View style={styles.actions}>
            <Pressable
              onPress={accept}
              accessibilityRole="button"
              accessibilityLabel={shown.confirmText}
              style={[styles.btn, { backgroundColor: accent }]}
            >
              <Text maxFontSizeMultiplier={1.35} style={[styles.btnText, styles.btnTextPrimary]}>{shown.confirmText}</Text>
            </Pressable>

            <Pressable
              onPress={close}
              accessibilityRole="button"
              accessibilityLabel="ביטול"
              style={[styles.btn, { backgroundColor: theme.surfaceAlt }]}
            >
              <Text maxFontSizeMultiplier={1.35} style={[styles.btnText, { color: theme.label }]}>ביטול</Text>
            </Pressable>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 28,
  },
  scrim: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(15, 23, 42, 0.45)",
  },
  card: {
    width: "100%",
    maxWidth: 380,
    borderRadius: radii.sheet,
    paddingHorizontal: 24,
    paddingVertical: 24,
  },
  title: {
    fontFamily: fonts.display,
    fontSize: 19,
    fontWeight: "700",
    textAlign: "right",
    writingDirection: "rtl",
  },
  message: {
    fontFamily: fonts.body,
    fontSize: 14.5,
    lineHeight: 22,
    textAlign: "right",
    writingDirection: "rtl",
    marginTop: 8,
    marginBottom: 22,
  },
  actions: {
    flexDirection: rowStart,
    gap: 12,
  },
  btn: {
    flex: 1,
    minHeight: 46,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: radii.lg,
    alignItems: "center",
    justifyContent: "center",
  },
  btnText: {
    fontFamily: fonts.bodyBold,
    fontSize: 14.5,
    fontWeight: "700",
  },
  btnTextPrimary: {
    color: "#ffffff",
  },
});
