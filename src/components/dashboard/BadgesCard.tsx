import React, { useState } from "react";
import { Pressable, StyleSheet, View } from 'react-native';
import {
  ChevronDown,
  ChevronUp,
  Coins,
  Flame,
  FolderCheck,
  Hand,
  LifeBuoy,
  Trophy,
} from "lucide-react-native";
import { useAppTheme } from "@/contexts/ThemeContext";
import { fonts, radii, shadows } from "@/lib/theme";
import type { Badge } from "@/lib/badges";
import type { WeeklyStreak } from "@/lib/streaks";
import { AppText as Text } from '@/components/AppText';

/**
 * The badge shelf and the weekly streak. Everything shown is recomputed from
 * the wallet on every render (see `badges` and `weeklyStreak`), so the shelf
 * can never disagree with the wallet, and XP stays a label, not a balance.
 *
 * Like the quests card, it rests collapsed as one line and opens on tap.
 */
const BADGE_ICONS: Record<Badge["key"], typeof LifeBuoy> = {
  first_rescue: LifeBuoy,
  ten_uses: Hand,
  hundred_saved_month: Coins,
  gold_month: Trophy,
  organized_10: FolderCheck,
};

export function BadgesCard({ badges, streak }: { badges: Badge[]; streak: WeeklyStreak }) {
  const { theme } = useAppTheme();
  const [expanded, setExpanded] = useState(false);
  const unlocked = badges.filter((b) => b.unlocked).length;

  return (
    <View style={[styles.card, shadows.card, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}>
      <Pressable
        onPress={() => setExpanded((v) => !v)}
        accessibilityRole="button"
        accessibilityLabel={`התגים שלי, ${unlocked} מתוך ${badges.length} נפתחו. ${expanded ? "לחץ לכיווץ" : "לחץ לפתיחה"}`}
        style={styles.headerRow}
      >
        <Text style={[styles.title, { color: theme.text }]}>התגים שלי</Text>
        <View style={styles.headerMeta}>
          <Text style={[styles.summary, { color: theme.textMuted }]}>
            {expanded
              ? `${unlocked}/${badges.length} נפתחו`
              : `${unlocked}/${badges.length}${streak.current > 0 ? ` · 🔥 ${streak.current}` : ""}`}
          </Text>
          {expanded ? (
            <ChevronUp size={16} color={theme.textMuted} />
          ) : (
            <ChevronDown size={16} color={theme.textMuted} />
          )}
        </View>
      </Pressable>

      {expanded ? (
        <>
          <View style={[styles.row, { borderColor: theme.cardBorder }]}>
            <View style={[styles.iconWrap, { backgroundColor: `${theme.primary}1F` }]}>
              <Flame size={18} color={streak.current > 0 ? theme.primary : theme.textSubtle} />
            </View>
            <View style={styles.copy}>
              <Text style={[styles.rowTitle, { color: theme.text }]}>רצף שבועי</Text>
              <Text style={[styles.rowDescription, { color: theme.textMuted }]}>
                {streak.current > 0
                  ? `${streak.current} ${streak.current === 1 ? "שבוע" : "שבועות"} ברצף · השיא ${streak.longest}`
                  : streak.activeThisWeek
                    ? "השבוע הראשון שלך"
                    : "מימוש אחד בשבוע שומר על הרצף"}
              </Text>
            </View>
            {streak.current > 0 ? (
              <View style={[styles.xpPill, { backgroundColor: `${theme.primary}1F` }]}>
                <Text style={[styles.xpText, { color: theme.primary }]}>🔥 {streak.current}</Text>
              </View>
            ) : null}
          </View>

          {badges.map((badge) => {
            const Icon = BADGE_ICONS[badge.key];
            return (
              <View
                key={badge.key}
                style={[styles.row, { borderColor: theme.cardBorder }, !badge.unlocked && styles.locked]}
              >
                <View
                  style={[
                    styles.iconWrap,
                    { backgroundColor: badge.unlocked ? `${theme.success}1F` : theme.surfaceAlt },
                  ]}
                >
                  <Icon size={18} color={badge.unlocked ? theme.success : theme.textSubtle} />
                </View>
                <View style={styles.copy}>
                  <Text style={[styles.rowTitle, { color: theme.text }]}>{badge.title}</Text>
                  <Text style={[styles.rowDescription, { color: theme.textMuted }]}>{badge.description}</Text>
                </View>
                <View
                  style={[
                    styles.xpPill,
                    { backgroundColor: badge.unlocked ? `${theme.success}1F` : theme.surfaceAlt },
                  ]}
                >
                  <Text style={[styles.xpText, { color: badge.unlocked ? theme.success : theme.textMuted }]}>
                    {badge.unlocked ? `✓ ${badge.xp} XP` : `+${badge.xp} XP`}
                  </Text>
                </View>
              </View>
            );
          })}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radii.sheet,
    borderWidth: 1,
    padding: 12,
    marginTop: 12,
    gap: 8,
  },
  headerRow: {
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "space-between",
  },
  title: {
    fontFamily: fonts.bodyBold,
    fontSize: 15,
    fontWeight: "700",
    textAlign: "right",
    writingDirection: "rtl",
  },
  headerMeta: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 6,
  },
  summary: {
    fontFamily: fonts.body,
    fontSize: 12,
  },
  row: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 10,
    borderWidth: 1,
    borderRadius: radii.card,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  locked: {
    opacity: 0.55,
  },
  iconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  copy: { flex: 1, gap: 2 },
  rowTitle: {
    fontFamily: fonts.bodyBold,
    fontSize: 14,
    fontWeight: "700",
    textAlign: "right",
    writingDirection: "rtl",
  },
  rowDescription: {
    fontFamily: fonts.body,
    fontSize: 12,
    textAlign: "right",
    writingDirection: "rtl",
  },
  xpPill: {
    borderRadius: radii.pill,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  xpText: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
    fontWeight: "800",
  },
});
