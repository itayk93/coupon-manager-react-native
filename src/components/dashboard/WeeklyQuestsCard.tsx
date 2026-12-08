import React, { useState } from "react";
import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from "expo-router";
import { CheckCircle2, ChevronDown, ChevronUp, Circle } from "lucide-react-native";
import { useAppTheme } from "@/contexts/ThemeContext";
import { fonts, radii, shadows } from "@/lib/theme";
import type { WeeklyQuest } from "@/lib/weeklyQuests";
import { AppText as Text } from '@/components/AppText';

/**
 * The week's three quests on the dashboard. Progress is live wallet data (see
 * `weeklyQuests`), so the card is a window, not a ledger. Each row links to the
 * screen where the quest is done.
 *
 * The card rests collapsed as a single line — the home screen belongs to the
 * wallet, and the quests wait politely until tapped open.
 */
const QUEST_ROUTES: Record<WeeklyQuest["key"], string> = {
  rescue: "/at-risk",
  organize: "/coupons/add",
  first_saving: "/coupons",
};

export function WeeklyQuestsCard({ quests, daysLeft }: { quests: WeeklyQuest[]; daysLeft: number }) {
  const { theme } = useAppTheme();
  const router = useRouter();
  const [expanded, setExpanded] = useState(false);
  const doneCount = quests.filter((q) => q.done).length;
  const daysLabel = daysLeft === 0 ? "מסתיים היום" : daysLeft === 1 ? "יום אחד לסיום" : `${daysLeft} ימים לסיום`;

  return (
    <View style={[styles.card, shadows.card, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}>
      <Pressable
        onPress={() => setExpanded((v) => !v)}
        accessibilityRole="button"
        accessibilityLabel={`המשימות השבועיות, ${doneCount} מתוך ${quests.length} הושלמו. ${expanded ? "לחץ לכיווץ" : "לחץ לפתיחה"}`}
        style={styles.headerRow}
      >
        <Text style={[styles.title, { color: theme.text }]}>המשימות השבועיות</Text>
        <View style={styles.headerMeta}>
          <Text style={[styles.daysLeft, { color: theme.textMuted }]}>
            {expanded ? daysLabel : `${doneCount}/${quests.length} · ${daysLabel}`}
          </Text>
          {expanded ? (
            <ChevronUp size={16} color={theme.textMuted} />
          ) : (
            <ChevronDown size={16} color={theme.textMuted} />
          )}
        </View>
      </Pressable>

      {expanded
        ? quests.map((quest) => (
            <Pressable
              key={quest.key}
              onPress={() => router.push(QUEST_ROUTES[quest.key])}
              accessibilityRole="button"
              accessibilityLabel={`${quest.title}. ${quest.description}. התקדמות ${quest.progress} מתוך ${quest.target}`}
              style={[styles.questRow, { borderColor: theme.cardBorder }]}
            >
              {quest.done ? (
                <CheckCircle2 size={20} color={theme.success} />
              ) : (
                <Circle size={20} color={theme.textSubtle} />
              )}

              <View style={styles.questCopy}>
                <View style={styles.questTitleRow}>
                  <Text style={[styles.questTitle, { color: theme.text }]}>{quest.title}</Text>
                  <Text style={[styles.questProgress, { color: theme.textMuted }]}>
                    {quest.progress}/{quest.target}
                  </Text>
                </View>
                <Text style={[styles.questDescription, { color: theme.textMuted }]}>{quest.description}</Text>
              </View>

              <View style={[styles.xpPill, { backgroundColor: quest.done ? `${theme.success}1F` : theme.surfaceAlt }]}>
                <Text style={[styles.xpText, { color: quest.done ? theme.success : theme.textMuted }]}>
                  {quest.done ? `✓ ${quest.xp} XP` : `+${quest.xp} XP`}
                </Text>
              </View>
            </Pressable>
          ))
        : null}

      {expanded && doneCount === quests.length ? (
        <Text style={[styles.allDone, { color: theme.success }]}>כל המשימות הושלמו! קופוני גאה בך 🎉</Text>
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
  daysLeft: {
    fontFamily: fonts.body,
    fontSize: 12,
  },
  questRow: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 10,
    borderWidth: 1,
    borderRadius: radii.card,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  questCopy: { flex: 1, gap: 2 },
  questTitleRow: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 8,
  },
  questTitle: {
    fontFamily: fonts.bodyBold,
    fontSize: 14,
    fontWeight: "700",
    textAlign: "right",
    writingDirection: "rtl",
  },
  questProgress: {
    fontFamily: fonts.bodyBold,
    fontSize: 12,
  },
  questDescription: {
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
  allDone: {
    fontFamily: fonts.bodyBold,
    fontSize: 13,
    textAlign: "center",
    writingDirection: "rtl",
  },
});
