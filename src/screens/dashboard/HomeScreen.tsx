import React, { useCallback, useMemo, useState } from "react";
import { View, StyleSheet, RefreshControl, Pressable } from 'react-native';
import { SafeAreaView } from "react-native-safe-area-context";
import Animated, { scrollTo } from "react-native-reanimated";
import { GestureDetector } from "react-native-gesture-handler";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ChevronLeft, RefreshCw, Sparkles } from "lucide-react-native";
import { CouponAccessHero } from "@/components/dashboard/CouponAccessHero";
import { MonthlySavingsCard } from "@/components/dashboard/MonthlySavingsCard";
import { WeeklyQuestsCard } from "@/components/dashboard/WeeklyQuestsCard";
import { BadgesCard } from "@/components/dashboard/BadgesCard";
import { CouponSection } from "@/components/dashboard/CouponSection";
import { CompanyCardsSlider } from "@/components/dashboard/CompanyCardsSlider";
import { CompanySheet } from "@/components/dashboard/CompanySheet";
import { QuickUsageModal } from "@/components/dashboard/QuickUsageModal";
import { OnboardingBanner, useOnboardingPending } from "@/components/layout/OnboardingBanner";
import { PushNudgeBanner } from "@/components/layout/PushNudgeBanner";
import { PushPrimer } from "@/components/layout/PushPrimer";
import { CouponCardSkeleton } from "@/components/coupons/CouponCardSkeleton";
import { PullUpIndicator, usePullUpAction } from "@/components/ui/PullUpAction";
import { useContentStyle } from "@/hooks/useResponsive";
import { EmptyState } from "@/components/ui/EmptyState";
import { useCoupons, DecryptedCoupon } from "@/hooks/useCoupons";
import { useCouponUsageStats, useSavingsByMonth, useUsageTimestamps } from "@/hooks/useCouponUsage";
import { useCouponTagsMap } from "@/hooks/useTags";
import { useAppTheme } from "@/contexts/ThemeContext";
import { fonts, radii } from "@/lib/theme";
import { rowStart } from "@/lib/rtl";
import { onTabRetap } from "@/lib/tabBarRetap";
import { companyCards } from "@/lib/companyCards";
import { companyKey } from "@/lib/companyName";
import { dashboardVisibleCoupons } from "@/lib/dashboardCouponOrder";
import { israelYearMonth } from "@/lib/israelTime";
import { weeklyQuests } from "@/lib/weeklyQuests";
import { badges as walletBadges } from "@/lib/badges";
import { weeklyStreak } from "@/lib/streaks";
import { widgetSelection } from "@/lib/widgetSelection";
import { expiringSoon } from "@/lib/homeHero";
import { couponRouteId } from "@/lib/entityId";
import { AppText as Text } from '@/components/AppText';

/**
 * The home screen.
 *
 * Answers "how much do I have, what is about to expire, and what do I reach for"
 * in one glance, and gets out of the way. The mascot holds the balance, the
 * search field is the primary action, and the coupons sit below in two short
 * sections, a card per row.
 */
const MAX_SECTION_CARDS = 4;

// Monthly savings, weekly quests and badges cards. Hidden until decided.
const SHOW_GAMIFICATION = false;
const NO_COUPONS: DecryptedCoupon[] = [];

export function HomeScreen() {
  const router = useRouter();
  const searchParams = useLocalSearchParams<{ saved?: string; savedCouponId?: string }>();
  const { theme } = useAppTheme();
  const { data: coupons = [], isLoading, isError, refetch, isRefetching } = useCoupons();
  const { data: usageStats } = useCouponUsageStats(coupons);
  const { data: savingsMonths = {} } = useSavingsByMonth(coupons);
  const monthSavings = savingsMonths[israelYearMonth()] ?? 0;
  // The weekly quests read the same wallet and usage stats; nothing is stored.
  const quests = useMemo(
    () => weeklyQuests(coupons, usageStats?.latestUsageByCoupon ?? {}),
    [coupons, usageStats]
  );
  // The week runs Sunday to Saturday; 0 on Saturday itself.
  const questDaysLeft = 6 - new Date().getDay();
  // The badges and the streak read the same wallet; nothing is stored.
  const { data: usageRows = [] } = useUsageTimestamps(SHOW_GAMIFICATION ? coupons : NO_COUPONS);
  const badgeList = useMemo(() => walletBadges(coupons, usageRows, savingsMonths), [coupons, usageRows, savingsMonths]);
  const streak = useMemo(() => weeklyStreak(usageRows.map((r) => r.timestamp)), [usageRows]);
  const { data: tagsMap = {} } = useCouponTagsMap();
  const [isUsageOpen, setIsUsageOpen] = useState(false);
  const [usageCoupon, setUsageCoupon] = useState<DecryptedCoupon | null>(null);
  // Which company's coupons are open in the sheet — the screen's fast path.
  const [sheetCompany, setSheetCompany] = useState<string | null>(null);
  const onboardingPending = useOnboardingPending();
  // A grid column: this screen is cards filling their width, not a form.
  const contentStyle = useContentStyle("grid");

  // Stable across renders so the gesture is not rebuilt mid-drag. Same place
  // and same call as the bottom bar's + , so both ways of adding a coupon land
  // on the scanner — which has its own way through to typing one in.
  const addCoupon = useCallback(() => router.navigate("/scanner"), [router]);
  const pullUp = usePullUpAction({ onTrigger: addCoupon });

  // Re-tapping the דשבורד tab scrolls home back to the top, the native tab-bar
  // convention this custom bar has to wire by hand (see tabBarRetap).
  React.useEffect(
    () =>
      onTabRetap("/", () => {
        scrollTo(pullUp.scrollRef, 0, 0, true);
      }),
    [pullUp.scrollRef]
  );

  // Same ordering the dashboard uses: most recently used first, then most
  // often used, then newest. Imported rather than re-invented so a coupon can
  // never be "recent" on one screen and buried on the other.
  const visibleCoupons = useMemo(
    () => dashboardVisibleCoupons(coupons, usageStats),
    [coupons, usageStats]
  );

  const sheetCoupons = useMemo(
    () =>
      sheetCompany
        ? visibleCoupons.filter((coupon) => companyKey(coupon.company) === companyKey(sheetCompany))
        : [],
    [visibleCoupons, sheetCompany]
  );

  const expiring = useMemo(
    () => expiringSoon(coupons).slice(0, MAX_SECTION_CARDS).map((entry) => entry.coupon),
    [coupons]
  );

  // Companies, most recently used first. The ordering is imported rather than
  // re-derived here — see `companyCards` — so a shop is never near the top on
  // one screen and buried on another.
  const cards = useMemo(
    () => companyCards(visibleCoupons, usageStats),
    [visibleCoupons, usageStats]
  );

  /**
   * The second section: what the user reaches for. Coupons they pinned to the
   * widget come first, then the recently used ones, skipping anything the
   * expiring section is already showing.
   */
  const favourites = useMemo(() => {
    const shown = new Set(expiring.map((coupon) => coupon.id));
    const picked: DecryptedCoupon[] = [];
    for (const coupon of [...widgetSelection(visibleCoupons), ...visibleCoupons]) {
      if (shown.has(coupon.id)) continue;
      shown.add(coupon.id);
      picked.push(coupon);
      if (picked.length === MAX_SECTION_CARDS) break;
    }
    return picked;
  }, [expiring, visibleCoupons]);

  // Counted off the same grid the tile now opens, so the number on it and the
  // number of tiles on the companies screen cannot disagree.
  const companyCount = cards.length;

  const openCoupon = (coupon: DecryptedCoupon) =>
    router.push(`/coupons/${couponRouteId(coupon)}`);

  const reportUsage = (coupon: DecryptedCoupon) => {
    setUsageCoupon(coupon);
    setIsUsageOpen(true);
  };

  const stat = (value: string, label: string, onPress: () => void) => (
    <Pressable
      onPress={onPress}
      style={[styles.stat, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}`}
    >
      <Text style={[styles.statValue, { color: theme.text }]}>{value}</Text>
      <Text style={[styles.statLabel, { color: theme.textMuted }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );

  return (
    <SafeAreaView edges={["top"]} style={[styles.safeArea, { backgroundColor: theme.background }]}>
      <GestureDetector gesture={pullUp.gesture}>
        <Animated.ScrollView
          ref={pullUp.scrollRef}
          onScroll={pullUp.scrollHandler}
          scrollEventThrottle={16}
          style={styles.container}
          contentContainerStyle={[styles.scrollContent, contentStyle]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={isRefetching}
              onRefresh={refetch}
              tintColor={theme.primary}
              colors={[theme.primary]}
            />
          }
        >
          {/* A new account still gets the walkthrough prompt first — it is the one
              thing more useful than the search field when there is nothing to
              search. */}
          <OnboardingBanner />

          <CouponAccessHero
            coupons={coupons}
            isLoading={isLoading}
            justSavedCoupon={
              searchParams.saved === "1"
                ? coupons.find((c) => String(c.id) === String(searchParams.savedCouponId)) ?? null
                : null
            }
          />

          {/* The fast path, as high as the screen allows. Someone opening this
              app is usually at a till: they know the shop and need the barcode,
              so naming the shop is the shortest route there. Same component and
              same ordering as the dashboard, so a shop is never near the top on
              one screen and buried on the other. */}
          {/* Monthly level: the same savings the statistics screen totals,
              turned into a rank so the month has a goal. */}
          {/* Hidden for now, undecided. Flip SHOW_GAMIFICATION to bring back. */}
          {SHOW_GAMIFICATION ? (
            <>
              <MonthlySavingsCard monthSavings={monthSavings} />

              <WeeklyQuestsCard quests={quests} daysLeft={questDaysLeft} />

              <BadgesCard badges={badgeList} streak={streak} />
            </>
          ) : null}

          <CompanyCardsSlider
            companyCards={cards}
            selectedCompany={sheetCompany}
            onSelectCompany={setSheetCompany}
          />

          {isLoading && coupons.length === 0 ? (
            <View style={styles.skeletons}>
              {[1, 2].map((item) => (
                <CouponCardSkeleton key={item} />
              ))}
            </View>
          ) : null}

          <CouponSection
            title="כדאי להשתמש בקרוב"
            coupons={expiring}
            tagsMap={tagsMap}
            keyPrefix="expiring"
            onOpen={openCoupon}
            onReportUsage={reportUsage}
          />
          <CouponSection
            title="בשימוש לאחרונה"
            coupons={favourites}
            tagsMap={tagsMap}
            keyPrefix="favourite"
            onOpen={openCoupon}
            onReportUsage={reportUsage}
          />

          {visibleCoupons.length > 0 ? (
            <>
              {/* Each tile names the filter it wants, including the one that
                  wants none of them. The list is a tab route, so it is usually
                  still mounted with whatever filter the last tile set: two of
                  these used to travel with no params at all, which the list
                  reads as "nothing to apply" — so after "פגים בקרוב" the other
                  two landed on a list still filtered to what is expiring. */}
              <View style={styles.statsRow}>
                {stat(String(visibleCoupons.length), "קופונים פעילים", () =>
                  router.navigate({ pathname: "/coupons", params: { initialStatus: "active" } })
                )}
                {stat(String(companyCount), "חברות", () => router.push("/companies"))}
                {stat(String(expiringSoon(coupons).length), "פגים בקרוב", () =>
                  router.push({ pathname: "/coupons", params: { initialStatus: "expiring" } })
                )}
              </View>

              <Pressable
                onPress={() => router.navigate("/coupons")}
                style={styles.seeAllBtn}
                accessibilityRole="button"
              >
                <ChevronLeft size={16} color={theme.primary} />
                <Text style={[styles.seeAllText, { color: theme.primary }]}>לכל הקופונים</Text>
              </Pressable>
            </>
          ) : null}

          {visibleCoupons.length === 0 && !isLoading ? (
            isError ? (
              <EmptyState
                visual={null}
                icon={<RefreshCw size={28} color={theme.danger} />}
                title="לא הצלחנו לטעון את הארנק"
                subtitle="בדקו את החיבור לרשת ונסו שוב"
                actionTitle="נסה שוב"
                onAction={() => void refetch()}
              />
            ) : (
              <EmptyState
                // No second character: the hero's mascot is a few points above this
                // card, and two of him on one screen is one too many.
                visual={null}
                icon={<Sparkles size={28} color={theme.primary} />}
                title="הארנק מחכה לקופון הראשון"
                subtitle="מוסיפים קופון ומתחילים לשמור על כל שקל"
                actionTitle="הוספת קופון"
                onAction={() => router.push("/scanner")}
              />
            )
          ) : null}

          {/* Below the coupons on purpose: a permission prompt must not be the
              thing standing between the user and the search field. */}
          {onboardingPending ? null : <PushNudgeBanner hasCoupons={coupons.length > 0} />}
        </Animated.ScrollView>
      </GestureDetector>
      {/* The first thing a new install is asked, once onboarding is out of the
          way: our own warm ask, and only a yes on it reaches the system
          dialog. Home is the routed screen, so it lives here. */}
      {onboardingPending ? null : <PushPrimer />}

      {/* Under the page, so the pull draws it out of the bottom edge instead
          of dropping it on top of the content. */}
      <PullUpIndicator travel={pullUp.travel} armed={pullUp.armed} label="קופון חדש" />

      <CompanySheet
        company={sheetCompany}
        coupons={sheetCoupons}
        onClose={() => setSheetCompany(null)}
      />

      <QuickUsageModal
        visible={isUsageOpen}
        onClose={() => {
          setIsUsageOpen(false);
          setUsageCoupon(null);
        }}
        coupons={coupons}
        preselectedCoupon={usageCoupon}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  container: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 12,
    // Adding a coupon lives in the bottom bar's centre button, so nothing
    // floats over the end of the page any more.
    paddingBottom: 120,
  },
  skeletons: {
    marginTop: 4,
  },
  statsRow: {
    flexDirection: rowStart,
    gap: 8,
    marginTop: 12,
  },
  stat: {
    flex: 1,
    borderWidth: 1,
    borderRadius: radii.card,
    paddingVertical: 12,
    paddingHorizontal: 12,
    alignItems: "center",
  },
  statValue: {
    fontFamily: fonts.display,
    fontSize: 19,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  statLabel: {
    fontFamily: fonts.body,
    fontSize: 12,
    marginTop: 4,
    textAlign: "center",
  },
  seeAllBtn: {
    flexDirection: "row",
    alignSelf: "center",
    alignItems: "center",
    gap: 2,
    paddingVertical: 14,
  },
  seeAllText: {
    fontFamily: fonts.bodyBold,
    fontSize: 13.5,
    fontWeight: "700",
  },
});
