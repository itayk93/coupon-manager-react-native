import React from "react";
import { StyleSheet, Pressable, View } from 'react-native';
import { Image } from "expo-image";
import { usePathname, useRouter } from "expo-router";
import { useContentStyle } from "@/hooks/useResponsive";
import { useAppTheme } from "@/contexts/ThemeContext";
import { fonts, radii } from "@/lib/theme";
import { BrandMark } from "@/components/ui/BrandMark";
import { AppText as Text } from '@/components/AppText';

const LINKS = [
  { label: "אודות", path: "/about" },
  { label: "שאלות נפוצות", path: "/faq" },
  { label: "מדיניות פרטיות", path: "/privacy" },
  { label: "תנאי שימוש", path: "/terms" },
] as const;

/**
 * Top bar for the public content pages (about / FAQ / privacy), per the
 * redesign: brand on one side, section links in the middle, a login action on
 * the other side.
 */
export function ContentHeader() {
  const contentStyle = useContentStyle("grid");
  const router = useRouter();
  const pathname = usePathname();
  const { theme } = useAppTheme();

  return (
    <View style={[styles.shell, { backgroundColor: theme.card, borderBottomColor: theme.cardBorder }]}>
      <View style={[styles.bar, contentStyle]}>
      <Pressable
        onPress={() => router.navigate("/(tabs)")}
        style={styles.brand}
      >
        <BrandMark width={180} />
      </Pressable>

      <View style={styles.nav}>
        {LINKS.map((link) => {
          const active = pathname === link.path;
          return (
            <Pressable key={link.path} onPress={() => router.push(link.path)}>
              <Text
                style={[
                  styles.navText,
                  { color: active ? theme.primary : theme.textSecondary },
                ]}
              >
                {link.label}
              </Text>
            </Pressable>
          );
        })}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // The bar's background spans the whole width; its contents stop at the
  // content column, so the rule under it still reaches both edges.
  shell: {
    borderBottomWidth: 1,
  },
  bar: {
    minHeight: 64,
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 12,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  brand: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 8,
  },
  nav: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 20,
  },
  navText: {
    fontFamily: fonts.bodyBold,
    fontSize: 14,
    fontWeight: "600",
  },
});

export const contentStyles = StyleSheet.create({
  eyebrow: {
    alignSelf: "flex-end",
    borderRadius: radii.pill,
    paddingHorizontal: 14,
    paddingVertical: 6,
    marginBottom: 16,
  },
  eyebrowText: {
    fontFamily: fonts.bodyBold,
    fontSize: 13,
    fontWeight: "700",
  },
  h1: {
    fontFamily: fonts.display,
    fontSize: 32,
    fontWeight: "800",
    letterSpacing: -0.6,
    textAlign: "right",
    marginBottom: 16,
  },
  lead: {
    fontFamily: fonts.body,
    fontSize: 16,
    lineHeight: 28,
    textAlign: "right",
    marginBottom: 32,
  },
  footer: {
    fontFamily: fonts.body,
    fontSize: 13,
    textAlign: "center",
    paddingVertical: 24,
    borderTopWidth: 1,
  },
});
