import React, { useEffect, useRef, useState } from "react";
import { Animated, Easing, Pressable, StyleSheet, View } from "react-native";
import { ChevronDown, ChevronUp } from "lucide-react-native";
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
 * what that one buzz opens: the unread rows inside a single card, so the screen
 * reads as one thing that arrived rather than a list that happens to be long
 * today.
 *
 * A batch of one gets no header at all — a wrapper with a title, a subtitle and
 * a mascot around a single sentence is ceremony for nothing. A batch past four
 * opens in place rather than pointing at rows further down.
 *
 * Motion is one movement — the card fades in and rises 12px over 240ms — and it
 * never plays for someone who asked for less.
 */
type Props = {
  items: FeedItem[];
  reduceMotion: boolean;
  onPressItem: (item: FeedItem) => void;
  now?: Date;
};

export function ArrivalCard({ items, reduceMotion, onPressItem, now }: Props) {
  const { theme } = useAppTheme();
  const [expanded, setExpanded] = useState(false);
  const copy = arrivalCopy(items.length);
  const { shown, rest } = expanded ? { shown: items, rest: 0 } : splitArrival(items);
  const single = items.length === 1;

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
      {single ? null : (
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={[styles.title, { color: theme.text }]}>{copy.title}</Text>
            <Text style={[styles.subtitle, { color: theme.textMuted }]}>{copy.subtitle}</Text>
          </View>
          <Kuponi state="nod" size={40} reduceMotion={reduceMotion} />
        </View>
      )}

      <View>
        {shown.map((item, index) => (
          <NotificationRow
            key={item.id}
            item={item}
            unread
            showDot={false}
            last={index === shown.length - 1 && rest === 0}
            onPress={() => onPressItem(item)}
            now={now}
          />
        ))}
      </View>

      {rest > 0 ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => setExpanded(true)}
          style={[styles.more, { borderTopColor: theme.divider }]}
        >
          <Text style={[styles.moreText, { color: theme.primary }]}>הצג עוד {rest} עדכונים</Text>
          <ChevronDown size={16} color={theme.primary} />
        </Pressable>
      ) : null}

      {expanded && items.length > splitArrival(items).shown.length ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => setExpanded(false)}
          style={[styles.more, { borderTopColor: theme.divider }]}
        >
          <Text style={[styles.moreText, { color: theme.textSubtle }]}>הצג פחות</Text>
          <ChevronUp size={16} color={theme.textSubtle} />
        </Pressable>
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
  more: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingVertical: 11,
    paddingHorizontal: 14,
    flexDirection: rowStart,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  moreText: {
    fontFamily: fonts.bodyMedium,
    fontSize: 13,
    fontWeight: "600",
  },
});
