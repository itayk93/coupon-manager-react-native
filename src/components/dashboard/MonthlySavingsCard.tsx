import React from "react";
import { StyleSheet, View } from 'react-native';
import { useAppTheme } from "@/contexts/ThemeContext";
import { fonts, radii, shadows } from "@/lib/theme";
import { formatIls } from "@/lib/formatIls";
import { AppText as Text } from '@/components/AppText';

/**
 * Monthly savings levels: the month's verified savings turned into a visible
 * rank. Fixed thresholds for now — personalisation is a product decision, not
 * a default. Purely client-side: it reads the same `useSavingsByMonth` data
 * the statistics screen already computes, so nothing here writes anywhere.
 */
const LEVELS = [
  { key: "bronze", label: "ברונזה", threshold: 50, color: "#B0793F" },
  { key: "silver", label: "כסף", threshold: 150, color: "#8A93A6" },
  { key: "gold", label: "זהב", threshold: 300, color: "#D9A62E" },
] as const;

export function MonthlySavingsCard({ monthSavings }: { monthSavings: number }) {
  const { theme } = useAppTheme();
  const current = [...LEVELS].reverse().find((l) => monthSavings >= l.threshold) ?? null;
  const next = LEVELS.find((l) => monthSavings < l.threshold) ?? null;
  const floor = current?.threshold ?? 0;
  const progress = next
    ? Math.min(1, Math.max(0, (monthSavings - floor) / (next.threshold - floor)))
    : 1;
  const activeColor = current?.color ?? theme.textMuted;

  return (
    <View style={[styles.card, shadows.card, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}>
      <View style={styles.headerRow}>
        <Text style={[styles.title, { color: theme.text }]}>החיסכון שלי החודש</Text>
        <View style={[styles.levelPill, { backgroundColor: `${activeColor}1F` }]}>
          <Text style={[styles.levelPillText, { color: activeColor }]}>
            {current ? `דרגת ${current.label}` : "התחלה"}
          </Text>
        </View>
      </View>

      <Text style={[styles.amount, { color: theme.text }]}>{formatIls(monthSavings)}</Text>

      <View style={[styles.track, { backgroundColor: theme.surfaceAlt }]}>
        <View
          style={[
            styles.fill,
            { backgroundColor: current?.color ?? theme.primary, width: `${Math.round(progress * 100)}%` },
          ]}
        />
      </View>

      <Text style={[styles.hint, { color: theme.textMuted }]}>
        {next
          ? `עוד ${formatIls(next.threshold - monthSavings)} לדרגת ${next.label}`
          : "הגעת לדרגת זהב! כל הכבוד 🏆"}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radii.sheet,
    borderWidth: 1,
    padding: 16,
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
  levelPill: {
    borderRadius: radii.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  levelPillText: {
    fontFamily: fonts.bodyBold,
    fontSize: 12,
    fontWeight: "800",
  },
  amount: {
    fontFamily: fonts.display,
    fontSize: 28,
    fontWeight: "800",
    textAlign: "right",
    writingDirection: "rtl",
  },
  track: {
    height: 8,
    borderRadius: 4,
    overflow: "hidden",
    // The bar grows from the right, as Hebrew expects.
    transform: [{ scaleX: -1 }],
  },
  fill: {
    height: "100%",
    borderRadius: 4,
  },
  hint: {
    fontFamily: fonts.body,
    fontSize: 12,
    textAlign: "right",
    writingDirection: "rtl",
  },
});
