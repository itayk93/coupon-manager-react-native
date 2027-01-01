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
  Trash2,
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
 * The icon tile is the fastest way to tell kinds apart at a glance, so each
 * kind owns a glyph and a tint — and the tints mean something: amber is money
 * about to be lost, green is money kept, blue is something that just happened
 * to the wallet, and gamification stays gold so it never looks like a deadline.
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
    case "monthly_summary":
    case "multipass_summary":
      return { Icon: BarChart3, tint: theme.primaryTint, color: theme.primary };
    case "idle_money":
      return { Icon: WalletCards, tint: theme.successBg, color: theme.successText };
    case "share_received":
      return { Icon: Gift, tint: theme.primaryTint, color: theme.primary };
    case "coupon_finished":
      return { Icon: CheckCircle2, tint: theme.successBg, color: theme.successText };
    case "purchase_recorded":
      return { Icon: Receipt, tint: theme.primaryTint, color: theme.primary };
    case "coupon_milestone":
    case "badge_unlocked":
    case "level_up":
      return { Icon: Award, tint: theme.warningBg, color: theme.warningText };
    case "streak_extended":
      return { Icon: Flame, tint: theme.coralBg, color: theme.coral };
    case "challenge_received":
    case "challenge_accepted":
    case "challenge_completed":
      return { Icon: Handshake, tint: theme.primaryTint, color: theme.primary };
    case "quest_completed":
      return { Icon: Sparkles, tint: theme.warningBg, color: theme.warningText };
    case "balance_updated":
    case "usage_recorded":
    case "unrecorded_usage":
    case "usage_detected":
    case "weekly_pick":
      return { Icon: RefreshCw, tint: theme.primaryTint, color: theme.primary };
    default:
      return { Icon: Bell, tint: theme.neutralBg, color: theme.neutralText };
  }
}

type Props = {
  item: FeedItem;
  unread: boolean;
  /** Hide the hairline on the last row of a card. */
  last?: boolean;
  onPress: () => void;
  onDelete?: () => void;
  now?: Date;
};

export function NotificationRow({ item, unread, last, onPress, onDelete, now }: Props) {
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
        <Icon size={20} color={color} strokeWidth={1.75} />
      </View>

      <View style={styles.contentCol}>
        <View style={styles.titleLine}>
          {unread ? <View style={[styles.dot, { backgroundColor: theme.primary }]} /> : null}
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

      {onDelete ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`הסרת ההתראה: ${item.title}`}
          hitSlop={8}
          onPress={(event) => {
            event.stopPropagation();
            onDelete();
          }}
          style={styles.removeButton}
        >
          <Trash2 size={16} color={theme.textSubtle} />
        </Pressable>
      ) : null}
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
    width: 40,
    height: 40,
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
  },
  message: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
    textAlign: "right",
    marginTop: 3,
  },
  removeButton: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "center",
  },
});
