import { couponRemainingValue } from "@/lib/couponTotals";
import React from "react";
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { SafeAreaView } from "react-native-safe-area-context";
import { Swipeable } from "react-native-gesture-handler";
import { useRouter } from "expo-router";
import { Bell, CheckCheck, ChevronLeft, Clock, Trash2 } from "lucide-react-native";
import { Header } from "@/components/ui/Header";
import { EmptyState } from "@/components/ui/EmptyState";
import { KuponiFloating } from "@/components/ui/Kuponi";
import { ArrivalCard } from "@/components/notifications/ArrivalCard";
import { NotificationRow } from "@/components/notifications/NotificationRow";
import { useCoupons } from "@/hooks/useCoupons";
import {
  useHideNotification,
  useInAppNotifications,
  useMarkAllNotificationsViewed,
  useMarkNotificationViewed,
} from "@/hooks/useInAppNotifications";
import { useAppTheme } from "@/contexts/ThemeContext";
import { useContentStyle } from "@/hooks/useResponsive";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { fonts, radii, shadows } from "@/lib/theme";
import { formatIls } from "@/lib/formatIls";
import { notify } from "@/lib/notify";
import { rowStart } from "@/lib/rtl";
import { legacyHebrew, mergeNotificationFeeds } from "@/lib/notificationFeed";
import {
  dayBucket,
  dayBucketLabel,
  type DayBucket,
  type FeedItem,
} from "@/lib/notificationGroups";
import { daysUntilExpiry, remainingPhrase } from "@/lib/expiryDays";
import { AppText as Text } from '@/components/AppText';

/**
 * The notification center.
 *
 * Two shapes on one screen, because there are two questions here. What arrived
 * while I was away is one card at the top — the same batch the phone buzzed
 * about once — so opening it feels like opening a thing, not scrolling a feed.
 * Everything already read is quieter below, under the day it happened.
 */
type Block =
  | { key: string; kind: "arrival"; items: FeedItem[] }
  | { key: string; kind: "section"; label: string; items: FeedItem[] };

const HISTORY_ORDER: DayBucket[] = ["today", "yesterday", "week", "earlier"];

export function NotificationsScreen() {
  const router = useRouter();
  const { theme } = useAppTheme();
  const contentStyle = useContentStyle("reading");
  const reduceMotion = useReduceMotion();
  const { data: coupons = [], refetch, isRefetching } = useCoupons();
  const { data: inAppRows = [], refetch: refetchInApp, isRefetching: isRefetchingInApp } = useInAppNotifications();
  const markViewed = useMarkNotificationViewed();
  const markAllViewed = useMarkAllNotificationsViewed();
  const hideNotification = useHideNotification();

  // Expiry is derived from the coupons on hand, not from stored rows: a stored
  // warning would keep saying "3 days left" for a week.
  const expiringItems: FeedItem[] = coupons
    .map((c) => ({ coupon: c, days: daysUntilExpiry(c.expiration) }))
    .filter((entry): entry is { coupon: (typeof coupons)[number]; days: number } =>
      entry.days !== null && entry.days >= 0 && entry.days <= 14 && entry.coupon.status !== "נוצל")
    // A coupon expiring tomorrow belongs above one expiring in ten days.
    .sort((a, b) => a.days - b.days)
    .map(({ coupon: c, days }) => ({
      id: `exp-${c.id}`,
      couponId: c.id,
      couponPublicId: c.public_id,
      title: `${c.company} מחכה למימוש`,
      message: `${remainingPhrase(days)} ו־${formatIls(Math.max(0, couponRemainingValue(c)))} לנצל.`,
      type: "warning" as const,
      urgent: days <= 3,
      timestamp: null,
      kind: "expiry",
    }));

  const persistedItems: FeedItem[] = (inAppRows || [])
    .filter((row) => row.type !== "expiry")
    .map((row) => ({
      id: `db-${row.id}`,
      // Rows written before notifications had kinds carry no title of their own.
      title: legacyHebrew(row.title || "עדכון בארנק"),
      message: legacyHebrew(row.message),
      type: "system",
      urgent: !row.viewed,
      timestamp: row.timestamp || null,
      link: row.link || null,
      persistedId: row.id,
      kind: row.type,
    }));

  const notifications = mergeNotificationFeeds<FeedItem>([expiringItems, persistedItems]);

  // The arrival: everything unread that the server stored. These are the rows a
  // single grouped push was about, so they are shown as one card.
  const arrival = notifications
    .filter((n) => n.persistedId && n.urgent)
    .sort((a, b) => Date.parse(b.timestamp || "") - Date.parse(a.timestamp || ""));
  const arrivalIds = new Set(arrival.map((n) => n.id));

  // A coupon that dies in the next three days is money about to be lost, which
  // outranks everything else on this screen — it gets its own strip above the
  // arrival. The rest of the warnings are worth a look, not an alarm.
  const urgentWarnings = notifications.filter((n) => n.type === "warning" && n.urgent);
  const warnings = notifications.filter((n) => n.type === "warning" && !n.urgent);
  const warningIds = new Set([...urgentWarnings, ...warnings].map((n) => n.id));
  const history = notifications.filter((n) => !arrivalIds.has(n.id) && !warningIds.has(n.id));

  const blocks: Block[] = [];
  if (arrival.length > 0) blocks.push({ key: "arrival", kind: "arrival", items: arrival });
  if (warnings.length > 0) blocks.push({ key: "warnings", kind: "section", label: "כדאי לממש", items: warnings });
  for (const bucket of HISTORY_ORDER) {
    const items = history.filter((item) => dayBucket(item.timestamp) === bucket);
    if (items.length > 0) {
      blocks.push({ key: `day-${bucket}`, kind: "section", label: dayBucketLabel(bucket), items });
    }
  }

  const unreadIds = arrival.map((n) => n.persistedId!).filter(Boolean);

  const markAllRead = () => {
    markAllViewed.mutate(undefined, {
      onSuccess: () => notify.success("כל ההתראות סומנו כנקראו"),
      onError: () => notify.error("לא הצלחנו לסמן את ההתראות"),
    });
  };

  const hideItem = (item: FeedItem) => {
    if (!item.persistedId) return;
    hideNotification.mutate(item.persistedId, {
      onSuccess: () => notify.success("ההתראה הוסרה", item.title),
      onError: () => notify.error("לא הצלחנו להסיר את ההתראה"),
    });
  };

  const openItem = (item: FeedItem, unread: boolean) => {
    if (item.persistedId && unread) markViewed.mutate(item.persistedId);
    if (item.couponId) router.push(`/coupons/${item.couponPublicId || item.couponId}`);
    // Each kind points at the screen that answers it: savings at the chart, a
    // share at the sharing list, an expiry at the coupons.
    else if (item.link) router.push(item.link as any);
  };

  const renderRow = (item: FeedItem, unread: boolean, last: boolean) => {
    const row = (
      <NotificationRow
        item={item}
        unread={unread}
        last={last}
        onPress={() => openItem(item, unread)}
      />
    );

    // Only stored rows can be hidden; live expiry warnings would come straight
    // back on the next render, so they carry no swipe action.
    if (!item.persistedId) return <View key={item.id}>{row}</View>;

    return (
      <Swipeable
        key={item.id}
        friction={2}
        rightThreshold={40}
        renderRightActions={() => (
          <Pressable
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            onPress={() => hideItem(item)}
            style={[styles.swipeAction, { backgroundColor: theme.danger }]}
          >
            <Trash2 size={18} color="#fff" />
          </Pressable>
        )}
      >
        {row}
      </Swipeable>
    );
  };

  const renderBlock = (block: Block) => {
    if (block.kind === "arrival") {
      return (
        <ArrivalCard
          items={block.items}
          reduceMotion={reduceMotion}
          onPressItem={(item) => openItem(item, true)}
        />
      );
    }
    return (
      <>
        <Text style={[styles.groupLabel, { color: theme.textSubtle }]}>
          {block.label} · {block.items.length}
        </Text>
        <View style={[styles.group, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}>
          {block.items.map((item, index) =>
            renderRow(item, item.urgent && !!item.persistedId, index === block.items.length - 1),
          )}
        </View>
      </>
    );
  };

  return (
    <SafeAreaView edges={[]} style={[styles.safeArea, { backgroundColor: theme.background }]}>
      <Header
        title="עדכונים"
        subtitle={arrival.length > 0 ? `${arrival.length} שלא נקראו` : undefined}
        showBack
        onBack={() => router.back()}
        rightAction={
          unreadIds.length > 0 ? (
            <Pressable
              onPress={markAllRead}
              disabled={markAllViewed.isPending}
              accessibilityRole="button"
              accessibilityLabel="סימון כל ההתראות כנקראו"
              style={[styles.markAllButton, { backgroundColor: theme.primaryTint }]}
            >
              <CheckCheck size={15} color={theme.primary} />
              <Text style={[styles.markAllText, { color: theme.primary }]}>סמן הכל כנקרא</Text>
            </Pressable>
          ) : undefined
        }
      />

      <FlatList
        style={[styles.container, contentStyle]}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        data={blocks}
        keyExtractor={(block) => block.key}
        renderItem={({ item: block }) => renderBlock(block)}
        refreshControl={
          <RefreshControl
            refreshing={isRefetching || isRefetchingInApp}
            onRefresh={() => {
              void refetch();
              // Stored notifications are a second query; pulling to refresh used
              // to leave them stale, so a share that just arrived never appeared.
              void refetchInApp();
            }}
            tintColor={theme.primary}
          />
        }
        ListHeaderComponent={
          urgentWarnings.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => openItem(urgentWarnings[0], false)}
              style={[styles.urgentStrip, { backgroundColor: theme.warningBg }]}
            >
              <Clock size={16} color={theme.warningText} />
              <View style={styles.urgentText}>
                <Text numberOfLines={1} style={[styles.urgentTitle, { color: theme.warningText }]}>
                  {urgentWarnings[0].title}
                </Text>
                <Text numberOfLines={1} style={[styles.urgentBody, { color: theme.warningText }]}>
                  {urgentWarnings[0].message}
                </Text>
              </View>
              <ChevronLeft size={16} color={theme.warningText} />
            </Pressable>
          ) : null
        }
        ListEmptyComponent={
          <EmptyState
            icon={<Bell size={32} color={theme.primary} />}
            title="הכול מעודכן"
            subtitle="כששובר יתקרב לתפוגה או שהארנק יתעדכן, נדאג להקפיץ לך את זה כאן."
          />
        }
      />

      {notifications.length > 0 ? <KuponiFloating reduceMotion={reduceMotion} /> : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  container: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  scrollContent: {
    paddingBottom: 120,
  },
  group: {
    borderRadius: radii.cardLg,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    marginBottom: 22,
    ...shadows.card,
  },
  groupLabel: {
    fontFamily: fonts.bodyBold,
    fontSize: 13,
    fontWeight: "600",
    textAlign: "right",
    marginBottom: 8,
    marginTop: 2,
  },
  urgentStrip: {
    flexDirection: rowStart,
    alignItems: "center",
    gap: 10,
    borderRadius: radii.cardLg,
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginBottom: 14,
  },
  urgentText: {
    flex: 1,
    minWidth: 0,
    alignItems: "flex-end",
  },
  urgentTitle: {
    fontFamily: fonts.bodyBold,
    fontSize: 14,
    fontWeight: "700",
    textAlign: "right",
  },
  urgentBody: {
    fontFamily: fonts.body,
    fontSize: 12.5,
    marginTop: 1,
    textAlign: "right",
    fontVariant: ["tabular-nums"],
  },
  swipeAction: {
    width: 72,
    alignItems: "center",
    justifyContent: "center",
  },
  markAllButton: {
    paddingHorizontal: 12,
    height: 34,
    borderRadius: radii.pill,
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  markAllText: {
    fontFamily: fonts.bodyMedium,
    fontSize: 12.5,
    fontWeight: "700",
  },
});
