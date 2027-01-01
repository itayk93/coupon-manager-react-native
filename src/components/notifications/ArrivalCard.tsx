import React, { useEffect, useRef } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";
import { BellRing } from "lucide-react-native";
import { useAppTheme } from "@/contexts/ThemeContext";
import { fonts, radii, shadows } from "@/lib/theme";
import { rowStart } from "@/lib/rtl";
import { Kuponi } from "@/components/ui/Kuponi";
import { arrivalCopy, splitArrival, type FeedItem } from "@/lib/notificationGroups";
import { NotificationRow } from "./NotificationRow";
import { AppText as Text } from "@/components/AppText";

/**
 * The arrival.
 *
 * When several notifications go out together the phone buzzes once, and this is
 * what that one buzz opens: every unread row inside a single card, so the screen
 * reads as one thing that arrived rather than a list that happens to be long
 * today. History sits below it on the plain background, quieter.
 *
 * Motion is one movement — the card fades in and rises 12px over 240ms, rows
 * following 40ms apart — and it never plays for someone who asked for less.
 */
type Props = {
  items: FeedItem[];
  reduceMotion: boolean;
  onPressItem: (item: FeedItem) => void;
  onDeleteItem?: (item: FeedItem) => void;
  now?: Date;
};

export function ArrivalCard({ items, reduceMotion, onPressItem, onDeleteItem, now }: Props) {
  const { theme } = useAppTheme();
  const { shown, rest } = splitArrival(items);
  const copy = arrivalCopy(items.length);

  const enter = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current;

  useEffect(() => {
    if (reduceMotion) {
      enter.setValue(1);
      return;
    }
    Animated.timing(enter, {
      toValue: 1,
      duration: 240,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();
  }, [enter, reduceMotion]);

  const style = {
    opacity: enter,
    transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }],
  };

  return (
    <Animated.View
      style={[
        styles.card,
        { backgroundColor: theme.card, borderColor: theme.cardBorder },
        style,
      ]}
    >
      <View style={styles.header}>
        <View style={[styles.headerIcon, { backgroundColor: theme.primaryTint }]}>
          <BellRing size={20} color={theme.primary} strokeWidth={1.75} />
        </View>
        <View style={styles.headerText}>
          <Text style={[styles.title, { color: theme.text }]}>{copy.title}</Text>
          <Text style={[styles.subtitle, { color: theme.textMuted }]}>{copy.subtitle}</Text>
        </View>
        <Kuponi state="nod" size={44} reduceMotion={reduceMotion} />
      </View>

      <View style={styles.rows}>
        {shown.map((item, index) => (
          <NotificationRow
            key={item.id}
            item={item}
            unread
            last={index === shown.length - 1 && rest === 0}
            onPress={() => onPressItem(item)}
            onDelete={onDeleteItem ? () => onDeleteItem(item) : undefined}
            now={now}
          />
        ))}
      </View>

      {rest > 0 ? (
        <View style={[styles.more, { borderTopColor: theme.divider }]}>
          <Text style={[styles.moreText, { color: theme.textSubtle }]}>ועוד {rest} בהמשך הרשימה</Text>
        </View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radii.sheet,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: 22,
    overflow: "hidden",
    ...shadows.card,
  },
  header: {
    flexDirection: rowStart,
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 12,
  },
  headerIcon: {
    width: 40,
    height: 40,
    borderRadius: radii.md,
    alignItems: "center",
    justifyContent: "center",
  },
  headerText: {
    flex: 1,
    minWidth: 0,
    alignItems: "flex-end",
  },
  title: {
    fontFamily: fonts.bodyBold,
    fontSize: 17,
    textAlign: "right",
  },
  subtitle: {
    fontFamily: fonts.body,
    fontSize: 12.5,
    marginTop: 2,
    textAlign: "right",
  },
  rows: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "transparent",
  },
  more: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingVertical: 10,
    paddingHorizontal: 14,
    alignItems: "flex-end",
  },
  moreText: {
    fontFamily: fonts.bodyMedium,
    fontSize: 12.5,
  },
});
