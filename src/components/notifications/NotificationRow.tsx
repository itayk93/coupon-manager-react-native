import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import {
  Award,
  BarChart3,
  Bell,
  CheckCircle2,
  Clock,
  Flame,
  Gift,
  Handshake,
  Receipt,
  RefreshCw,
  Sparkles,
  WalletCards,
} from "lucide-react-native";
import { useAppTheme } from "@/contexts/ThemeContext";
import { fonts, radii } from "@/lib/theme";
import { rowStart } from "@/lib/rtl";
import { relativeTime, type FeedItem } from "@/lib/notificationGroups";
import { AppText as Text } from "@/components/AppText";

/**
 * One line in the notification center.
 *
 * The icon tile is the fastest way to tell kinds apart, so each kind owns a
 * glyph. Tint is reserved for the two things that carry money — amber for a
 * coupon about to expire, green for money kept — and everything else stays
 * neutral, so those two actually stand out when they appear.
 *
 * Deleting is a swipe, not a button. A trash icon on every row gives a
 * destructive, rarely used action the leading edge of the screen, which in an
 * RTL layout is exactly where the eye lands first.
 */
type KindVisual = {
  Icon: typeof Bell;
  tint: string;
  color: string;
};

export function kindVisual(kind: string | null | undefined, theme: ReturnType<typeof useAppTheme>["theme"]): KindVisual {
  switch (kind) {
    case "expiry":
    case "expired_unused":
    case "streak_at_risk":
      return { Icon: Clock, tint: theme.warningBg, color: theme.warningText };
    case "idle_money":
    case "coupon_finished":
      return { Icon: CheckCircle2, tint: theme.successBg, color: theme.successText };
    case "share_received":
      return { Icon: Gift, tint: theme.primaryTint, color: theme.primary };
    case "monthly_summary":
    case "multipass_summary":
      return { Icon: BarChart3, tint: theme.neutralBg, color: theme.neutralText };
    case "purchase_recorded":
      return { Icon: Receipt, tint: theme.neutralBg, color: theme.neutralText };
    case "coupon_milestone":
    case "badge_unlocked":
    case "level_up":
      return { Icon: Award, tint: theme.warningBg, color: theme.warningText };
    case "streak_extended":
      return { Icon: Flame, tint: theme.coralBg, color: theme.coral };
    case "challenge_received":
    case "challenge_accepted":
    case "challenge_completed":
      return { Icon: Handshake, tint: theme.neutralBg, color: theme.neutralText };
    case "quest_completed":
      return { Icon: Sparkles, tint: theme.neutralBg, color: theme.neutralText };
    case "balance_updated":
    case "usage_recorded":
    case "unrecorded_usage":
    case "usage_detected":
    case "weekly_pick":
      return { Icon: RefreshCw, tint: theme.neutralBg, color: theme.neutralText };
    default:
      return { Icon: Bell, tint: theme.neutralBg, color: theme.neutralText };
  }
}

type Props = {
  item: FeedItem;
  unread: boolean;
  /** Hide the hairline on the last row of a card. */
  last?: boolean;
  /**
   * The unread dot. Off inside the arrival card: the whole card is unread, and
   * a dot on every row inside it is a third way of saying the same thing.
   */
  showDot?: boolean;
  onPress: () => void;
  now?: Date;
};

export function NotificationRow({ item, unread, last, showDot = true, onPress, now }: Props) {
  const { theme } = useAppTheme();
  const { Icon, tint, color } = kindVisual(item.kind, theme);
  const when = relativeTime(item.timestamp, now);

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={item.title}
      style={({ pressed }) => [
        styles.row,
        {
          borderBottomColor: last ? "transparent" : theme.divider,
          borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
          backgroundColor: pressed ? theme.surfaceAlt : "transparent",
        },
      ]}
    >
      <View style={[styles.iconTile, { backgroundColor: tint }]}>
        <Icon size={18} color={color} strokeWidth={1.75} />
      </View>

      <View style={styles.contentCol}>
        <View style={styles.titleLine}>
          {unread && showDot ? <View style={[styles.dot, { backgroundColor: theme.primary }]} /> : null}
          <Text
            numberOfLines={1}
            style={[
              styles.title,
              { color: unread ? theme.text : theme.textSecondary, fontWeight: unread ? "700" : "600" },
            ]}
          >
            {item.title}
          </Text>
          {when ? <Text style={[styles.time, { color: theme.textSubtle }]}>{when}</Text> : null}
        </View>
        <Text numberOfLines={2} style={[styles.message, { color: theme.textMuted }]}>
          {item.message}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: rowStart,
    alignItems: "flex-start",
    paddingVertical: 13,
    paddingHorizontal: 14,
    gap: 12,
  },
  iconTile: {
    width: 36,
    height: 36,
    borderRadius: radii.md,
    alignItems: "center",
    justifyContent: "center",
  },
  contentCol: {
    flex: 1,
    minWidth: 0,
    alignItems: "flex-end",
  },
  titleLine: {
    flexDirection: rowStart,
    alignItems: "center",
    alignSelf: "stretch",
    gap: 6,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  title: {
    flexShrink: 1,
    fontFamily: fonts.bodyBold,
    fontSize: 15,
    textAlign: "right",
  },
  time: {
    fontFamily: fonts.body,
    fontSize: 12,
    marginStart: "auto",
    // Counts and times line up in a column instead of shifting per digit.
    fontVariant: ["tabular-nums"],
  },
  message: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
    textAlign: "right",
    marginTop: 3,
    fontVariant: ["tabular-nums"],
  },
});
