import React from "react";
import {
  Platform,
  Pressable,
  type StyleProp,
  type PressableProps,
  type ViewStyle,
} from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import * as Haptics from "expo-haptics";
import { useReduceMotion } from "@/hooks/useReduceMotion";

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/**
 * A pressable that dips under the finger and springs back.
 *
 * The app had no press feedback beyond `activeOpacity`, which on a phone reads
 * as nothing at all: a fade of 0.7 over a white card is invisible in daylight,
 * and in a PWA there is no platform ripple to fall back on. A small scale is
 * the one cue that survives both.
 *
 * Deliberately understated. The dip is 3% on a card and finishes in 90ms,
 * because this fires on every tap in the app and anything larger turns a list
 * into a trampoline. The release spring is what makes it feel physical rather
 * than mechanical.
 *
 * Built on RN's `Animated`: `useNativeDriver` already switches itself off on
 * web, and transforms are the one property react-native-web animates without
 * dropping frames.
 */

type Props = Omit<PressableProps, "style"> & {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  /** How far to dip. Smaller for big surfaces, larger for small controls. */
  scaleTo?: number;
  /** A selection tick on press-in. Native only; web has no equivalent. */
  haptic?: boolean;
};

const PRESS_MS = 90;

export function PressableScale({
  children,
  style,
  scaleTo = 0.97,
  haptic = false,
  onPressIn,
  onPressOut,
  disabled,
  ...rest
}: Props) {
  const scale = useSharedValue(1);
  const reduceMotion = useReduceMotion();

  const press = (toValue: number) => {
    if (reduceMotion) return;
    scale.value = withTiming(toValue, {
      duration: PRESS_MS,
      easing: Easing.out(Easing.quad),
    });
  };

  const release = () => {
    if (reduceMotion) {
      scale.value = 1;
      return;
    }
    scale.value = withSpring(1, {
      damping: 14,
      stiffness: 260,
      mass: 0.6,
    });
  };

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <AnimatedPressable
      {...rest}
      disabled={disabled}
      style={[style, animatedStyle]}
      onPressIn={(event) => {
        if (!disabled) {
          press(scaleTo);
          if (haptic && Platform.OS !== "web") {
            void Haptics.selectionAsync().catch(() => {});
          }
        }
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        release();
        onPressOut?.(event);
      }}
    >
      {children}
    </AnimatedPressable>
  );
}
