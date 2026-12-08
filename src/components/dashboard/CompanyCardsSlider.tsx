import React, { useState } from "react";
import { View, StyleSheet, Pressable } from 'react-native';
import { ShimmerLogo } from "@/components/coupons/ShimmerLogo";
import { getCompanyColor, getCompanyLogoSource } from "@/lib/companyLogos";
import { useAppTheme } from "@/contexts/ThemeContext";
import { isFemaleUser } from "@/lib/gender";
import { PressableScale } from "@/components/ui/PressableScale";
import { useAuth } from "@/contexts/AuthContext";
import { fonts, radii, shadows } from "@/lib/theme";
import { useResponsive } from "@/hooks/useResponsive";
import { AppText as Text } from '@/components/AppText';

type CompanyCardItem = {
  company: string;
  count: number;
};

type CompanyCardsSliderProps = {
  companyCards: CompanyCardItem[];
  selectedCompany: string | null;
  onSelectCompany: (company: string) => void;
  /**
   * True where the grid is the whole screen rather than a section of one, so
   * every company is out and there is nothing to expand.
   */
  showAll?: boolean;
};

/** Space between company tiles, in points. */
const CARD_GAP = 8;

/**
 * "חברות עם קופונים פעילים" — a wrapping grid of company tiles, per the
 * redesign (the previous version was a horizontal slider).
 */
export function CompanyCardsSlider({
  companyCards,
  selectedCompany,
  onSelectCompany,
  showAll = false,
}: CompanyCardsSliderProps) {
  const { theme } = useAppTheme();
  const { user } = useAuth();
  const { columns, columnWidth, isCompact } = useResponsive();
  // Three logos across a phone, as drawn, and as many as fit on an iPad — with
  // always two rows before the "show all" toggle, whatever that count is.
  const perRow = isCompact ? 3 : columns(90, 6, CARD_GAP);
  const cardWidth = columnWidth(perRow, CARD_GAP);
  const collapsedCount = perRow * 2;
  const [isExpanded, setIsExpanded] = useState(false);
  const expanded = showAll || isExpanded;

  const isFemale = isFemaleUser(user?.gender);
  const showAllLabel = isFemale ? "הציגי הכול" : "הצג הכול";
  const showLessLabel = isFemale ? "הציגי פחות" : "הצג פחות";

  if (companyCards.length === 0) return null;

  return (
    <View style={styles.container}>
      <View style={styles.titleRow}>
        {!showAll && companyCards.length > collapsedCount ? (
          <Pressable
            onPress={() => setIsExpanded((current) => !current)}
            accessibilityRole="button"
            accessibilityState={{ expanded: isExpanded }}
          >
            <Text style={[styles.showAll, { color: theme.textMuted }]}>
              {expanded ? showLessLabel : showAllLabel}
            </Text>
          </Pressable>
        ) : <View />}
        <Text style={[styles.sectionTitle, { color: theme.text }]}> 
          חברות עם קופונים פעילים
        </Text>
      </View>

      <View style={styles.grid}>
        {(expanded ? companyCards : companyCards.slice(0, collapsedCount)).map((item) => {
          const isSelected = selectedCompany === item.company;
          const logoUri = getCompanyLogoSource(item.company);

          return (
            <PressableScale
              key={item.company}
              haptic
              accessibilityRole="button"
              accessibilityLabel={item.company}
              onPress={() => onSelectCompany(item.company)}
              style={[
                styles.card,
                { width: cardWidth },
                shadows.card,
                {
                  backgroundColor: theme.card,
                  borderColor: isSelected ? theme.primary : "transparent",
                  borderWidth: isSelected ? 2 : 0,
                },
              ]}
            >
              <ShimmerLogo
                source={logoUri}
                size={72}
                style={[styles.logoWrapper, { borderColor: theme.surfaceAlt }]}
                imageStyle={styles.logo}
                fallbackLabel={item.company}
                fallbackColor={getCompanyColor(item.company || "")}
              />

              <Text numberOfLines={1} style={[styles.companyName, { color: theme.text }]}>
                {item.company}
              </Text>

              <Text style={[styles.couponCount, { color: theme.textSubtle }]}> 
                {item.count === 1 ? "קופון אחד" : `${item.count} קופונים`}
              </Text>
            </PressableScale>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginTop: 20,
    marginBottom: 20,
  },
  sectionTitle: {
    fontFamily: fonts.display,
    fontSize: 17,
    fontWeight: "800",
    textAlign: "right",
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
  },
  showAll: {
    fontFamily: fonts.bodyBold,
    fontSize: 13,
  },
  grid: {
    flexDirection: "row-reverse",
    flexWrap: "wrap",
    gap: CARD_GAP,
  },
  card: {
    borderRadius: radii.card,
    minHeight: 98,
    paddingVertical: 9,
    paddingHorizontal: 6,
    alignItems: "center",
    gap: 5,
  },
  logoWrapper: {
    width: 44,
    height: 44,
    // Nested radius: card radius (16) minus the card's side padding (6).
    borderRadius: radii.card - 6,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  logo: {
    width: "80%",
    height: "80%",
    // Logos shot on white: multiply makes the white vanish into the card.
    mixBlendMode: "multiply",
  },
  companyName: {
    fontFamily: fonts.bodyBold,
    fontSize: 12.5,
    fontWeight: "700",
    textAlign: "center",
    maxWidth: "100%",
  },
  couponCount: {
    fontFamily: fonts.body,
    fontSize: 11,
  },
});
