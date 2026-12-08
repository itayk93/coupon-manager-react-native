import React, { useEffect, useRef, useState } from "react";
import { View, StyleSheet, ScrollView, Pressable, Image } from 'react-native';
import { FlashList } from "@shopify/flash-list";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Search, Plus, Trash2, Send, RefreshCw } from "lucide-react-native";
import { Header } from "@/components/ui/Header";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/Modal";
import { AdminLoading } from "@/components/admin/AdminLoading";
import { EmptyState } from "@/components/ui/EmptyState";
import { InstinctApiTab } from "@/screens/admin/InstinctApiTab";
import { ReferralsTab } from "@/screens/admin/ReferralsTab";
import { GeoAnalyticsTab } from "@/screens/admin/GeoAnalyticsTab";
import { NewslettersTab } from "@/screens/admin/NewslettersTab";
import { WidgetDebugPanel } from "@/components/WidgetDebugPanel";
import {
  useManageUsers,
  useAdminMessages,
  useCreateAdminMessage,
  useDeleteAdminMessage,
} from "@/hooks/useAdminManagement";
import {
  useCompanies,
  useUpsertCompany,
  useDeleteCompany,
} from "@/hooks/useCompanies";
import { useAdminTags, useRenameTag, useDeleteTag } from "@/hooks/useTags";
import { getCompanyLogoSource } from "@/lib/companyLogos";
import { useAuth } from "@/contexts/AuthContext";
import { useAppTheme } from "@/contexts/ThemeContext";
import { useContentStyle, useResponsive } from "@/hooks/useResponsive";
import { fonts, radii, shadows } from "@/lib/theme";
import { rowStart } from "@/lib/rtl";
import { notify } from "@/lib/notify";
import { AppText as Text, AppTextInput as TextInput } from '@/components/AppText';

type AdminTab =
  | "instinct"
  | "users"
  | "companies"
  | "tags"
  | "messages"
  | "referrals"
  | "geo"
  | "newsletters"
  | "widget"
  | "homealt";

const TAB_KEYS: AdminTab[] = [
  "instinct",
  "users",
  "companies",
  "tags",
  "messages",
  "referrals",
  "geo",
  "newsletters",
  "widget",
  "homealt",
];

export function AdminDashboardScreen() {
  const { user, isAdmin } = useAuth();
  const instinctAllowed = isAdmin && user?.id === 1;
  const contentStyle = useContentStyle("grid");
  const { gutter } = useResponsive();
  const router = useRouter();
  const { theme } = useAppTheme();
  const [activeTab, setActiveTab] = useState<AdminTab>("users");
  const tabsScrollRef = useRef<ScrollView>(null);

  // The bottom bar's שותפים tab points here with ?tab=referrals. Reading it in
  // an effect rather than as the initial state matters: the screen stays
  // mounted, so a second tap must still move the tab.
  const { tab: tabParam } = useLocalSearchParams<{ tab?: string }>();
  useEffect(() => {
    if (!tabParam) return;
    if (TAB_KEYS.includes(tabParam as AdminTab)) setActiveTab(tabParam as AdminTab);
  }, [tabParam]);

  const [userSearch, setUserSearch] = useState("");
  const { data: users = [], isLoading: loadingUsers, isError: errorUsers, refetch: refetchUsers } = useManageUsers(userSearch);

  const { data: companies = [], isLoading: loadingCompanies, isError: errorCompanies, refetch: refetchCompanies } = useCompanies();
  const upsertCompany = useUpsertCompany();
  const deleteCompany = useDeleteCompany();
  const [newCompanyName, setNewCompanyName] = useState("");
  const [newCompanyLogo, setNewCompanyLogo] = useState("");
  const [isCompanyModalOpen, setIsCompanyModalOpen] = useState(false);

  const { data: tags = [], isLoading: loadingTags, isError: errorTags, refetch: refetchTags } = useAdminTags();
  const renameTag = useRenameTag();
  const deleteTag = useDeleteTag();

  const { data: messages = [], isLoading: loadingMessages, isError: errorMessages, refetch: refetchMessages } = useAdminMessages();
  const createMessage = useCreateAdminMessage();
  const deleteMessage = useDeleteAdminMessage();
  const [messageText, setMessageText] = useState("");

  const handleAddCompany = async () => {
    if (!newCompanyName.trim()) {
      notify.error("יש להזין שם חברה");
      return;
    }
    await upsertCompany.mutateAsync({
      name: newCompanyName.trim(),
      image_path: newCompanyLogo.trim() || "default.png",
    });
    setNewCompanyName("");
    setNewCompanyLogo("");
    setIsCompanyModalOpen(false);
  };

  const handleSendMessage = async () => {
    if (!messageText.trim()) {
      notify.error("יש להקליד תוכן להודעת מנהל");
      return;
    }
    await createMessage.mutateAsync({
      message_text: messageText.trim(),
    });
    setMessageText("");
  };

  return (
    <SafeAreaView edges={[]} style={[styles.safeArea, { backgroundColor: theme.background }]}>
      <Header title="פאנל ניהול" showBack onBack={() => router.back()} />

      <View style={[styles.container, contentStyle]}>
        {/* Navigation Tabs — a horizontal pill rail. Seven tabs never fit one
            row in Hebrew, so let them scroll instead of wrapping mid-word. */}
        {/* The rail runs to both edges, whatever the page's gutter is. */}
        <View style={[styles.tabsRailWrap, { marginHorizontal: -gutter }]}>
          <ScrollView
            ref={tabsScrollRef}
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.tabsRail}
            onContentSizeChange={() => tabsScrollRef.current?.scrollToEnd({ animated: false })}
          >
            {(
              [
                { key: "instinct", label: "חיבור API" },
                { key: "users", label: "משתמשים" },
                { key: "companies", label: "חברות" },
                { key: "tags", label: "תגיות" },
                { key: "messages", label: "הודעות" },
                { key: "referrals", label: "הפניות" },
                { key: "geo", label: "גאוגרפיה" },
                { key: "newsletters", label: "ניוזלטר" },
                { key: "widget", label: "ווידג'ט" },
                { key: "homealt", label: "בית (ניסוי)" },
              ] as const
            ).filter(tab => tab.key !== "instinct" || instinctAllowed).map((tab) => {
              const isCurrent = activeTab === tab.key;
              return (
                <Pressable
                  key={tab.key}
                  onPress={() => setActiveTab(tab.key)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: isCurrent }}
                  style={[
                    styles.tabPill,
                    {
                      backgroundColor: isCurrent ? theme.primary : theme.surfaceAlt,
                      borderColor: isCurrent ? theme.primary : theme.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.tabPillText,
                      { color: isCurrent ? "#ffffff" : theme.textMuted },
                    ]}
                  >
                    {tab.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>

        {/* Tab 5: Referrals — the pilot dashboard. Everything it reads is
            gated by is_app_admin() inside the database, so this tab being
            hidden is a convenience and not the permission. */}
        {activeTab === "instinct" && instinctAllowed ? <InstinctApiTab /> : null}
        {activeTab === "referrals" ? <ReferralsTab /> : null}

        {/* Tab 6: Geo — city/region breakdown of activity. is_app_admin() gates
            the RPC in the database; hiding the tab is just convenience. */}
        {activeTab === "geo" ? <GeoAnalyticsTab /> : null}

        {/* Tab 7: Newsletters — authoring only. Sending is never wired here;
            drafts are reviewed and sent by hand. */}
        {activeTab === "newsletters" ? <NewslettersTab /> : null}

        {/* Tab 8: Widget debug — pins the home-screen widget to any scene so it
            can be checked on a device without waiting for a coupon to expire. */}
        {activeTab === "widget" ? (
          <ScrollView contentContainerStyle={styles.tabContent}>
            <WidgetDebugPanel />
          </ScrollView>
        ) : null}

        {/* Tab 9: the alternative home screen. It is not on the tab bar and the
            route itself turns non-admins away — this button is the only way in
            while the layout is being tried out. */}
        {activeTab === "homealt" ? (
          <ScrollView contentContainerStyle={styles.tabContent}>
            <View
              style={[
                styles.debugCard,
                { backgroundColor: theme.card, borderColor: theme.cardBorder },
              ]}
            >
              <Text style={[styles.debugTitle, { color: theme.text }]}>
                מסך בית אלטרנטיבי
              </Text>
              <Text style={[styles.debugBody, { color: theme.textMuted }]}>
                מסך הבית של קופוני: הודעה מקופוני, חיפוש, פילטרים מהירים ואז
                הקופונים עצמם. עמוד הבית הרגיל לא משתנה, והמסך הזה נגיש מכאן בלבד.
              </Text>
            </View>
          </ScrollView>
        ) : null}

        {/* Tab 1: Users */}
        {activeTab === "users" ? (
          <View style={styles.tabContent}>
            <View
              style={[
                styles.searchBar,
                { backgroundColor: theme.inputBg, borderColor: theme.border },
              ]}
            >
              <Search size={16} color={theme.textMuted} />
              <TextInput
                placeholder="חיפוש לפי אימייל או שם"
                placeholderTextColor={theme.textMuted}
                value={userSearch}
                onChangeText={setUserSearch}
                style={[styles.searchInput, { color: theme.text }]}
              />
            </View>

            {loadingUsers && users.length === 0 ? (
              <AdminLoading label="טוען משתמשים…" />
            ) : errorUsers && users.length === 0 ? (
              <EmptyState
                visual={null}
                icon={<RefreshCw size={24} color={theme.danger} />}
                title="לא הצלחנו לטעון משתמשים"
                subtitle="נסו שוב בעוד רגע"
                actionTitle="נסה שוב"
                onAction={() => void refetchUsers()}
              />
            ) : (
            <FlashList
              data={users}
              keyExtractor={(u: any) => String(u.id)}
              contentContainerStyle={{ paddingBottom: 24 }}
              ListEmptyComponent={
                <EmptyState visual={null} title="לא נמצאו משתמשים" subtitle="אפשר לנקות את החיפוש" />
              }
              renderItem={({ item }: any) => (
                <View
                  style={[
                    styles.userCard,
                    { backgroundColor: theme.card, borderColor: theme.cardBorder },
                  ]}
                >
                  <View style={[styles.userRoleBadge, { backgroundColor: theme.primaryTint }]}>
                    <Text style={[styles.userRoleText, { color: theme.primaryDark }]}>
                      {item.is_admin ? "מנהל" : "משתמש"}
                    </Text>
                  </View>

                  <View style={styles.userInfoCol}>
                    <Text style={[styles.userName, { color: theme.text }]}>
                      {item.first_name} {item.last_name}
                    </Text>
                    <Text style={[styles.userEmail, { color: theme.textMuted }]}>
                      {item.email}
                    </Text>
                  </View>
                </View>
              )}
            />
            )}
          </View>
        ) : null}

        {/* Tab 2: Companies */}
        {activeTab === "companies" ? (
          <View style={styles.tabContent}>
            <Button
              title="הוסף חברה חדשה"
              onPress={() => setIsCompanyModalOpen(true)}
              icon={<Plus size={18} color="#ffffff" />}
              style={{ marginBottom: 12 }}
            />

            {loadingCompanies && companies.length === 0 ? (
              <AdminLoading label="טוען חברות…" />
            ) : errorCompanies && companies.length === 0 ? (
              <EmptyState
                visual={null}
                icon={<RefreshCw size={24} color={theme.danger} />}
                title="לא הצלחנו לטעון חברות"
                subtitle="נסו שוב בעוד רגע"
                actionTitle="נסה שוב"
                onAction={() => void refetchCompanies()}
              />
            ) : (
            <FlashList
              data={companies}
              keyExtractor={(c) => String(c.id)}
              contentContainerStyle={{ paddingBottom: 24 }}
              ListEmptyComponent={
                <EmptyState visual={null} title="אין חברות רשומות" subtitle="הוסיפו חברה חדשה למעלה" />
              }
              renderItem={({ item }) => (
                <View
                  style={[
                    styles.companyAdminRow,
                    { backgroundColor: theme.card, borderColor: theme.cardBorder },
                  ]}
                >
                  <Pressable
                    hitSlop={10}
                    accessibilityRole="button"
                    accessibilityLabel={`מחיקת חברת ${item.name}`}
                    onPress={() => {
                      notify.confirm(
                        "מחיקת חברה",
                        `האם למחוק את חברת ${item.name}?`,
                        () => deleteCompany.mutate(item.id),
                        "מחק"
                      );
                    }}
                  >
                    <Trash2 size={16} color={theme.danger} />
                  </Pressable>

                  <View style={styles.companyAdminInfo}>
                    <Text style={[styles.companyAdminName, { color: theme.text }]}>
                      {item.name}
                    </Text>
                    <Image
                      source={getCompanyLogoSource(item.name)}
                      style={styles.adminLogo}
                      resizeMode="contain"
                    />
                  </View>
                </View>
              )}
            />
            )}
          </View>
        ) : null}

        {/* Tab 3: Tags */}
        {activeTab === "tags" ? (
          <View style={styles.tabContent}>
            {loadingTags && tags.length === 0 ? (
              <AdminLoading label="טוען תגיות…" />
            ) : errorTags && tags.length === 0 ? (
              <EmptyState
                visual={null}
                icon={<RefreshCw size={24} color={theme.danger} />}
                title="לא הצלחנו לטעון תגיות"
                subtitle="נסו שוב בעוד רגע"
                actionTitle="נסה שוב"
                onAction={() => void refetchTags()}
              />
            ) : (
            <FlashList
              data={tags}
              keyExtractor={(t) => String(t.id)}
              contentContainerStyle={{ paddingBottom: 24 }}
              ListEmptyComponent={
                <EmptyState visual={null} title="אין תגיות" subtitle="תגיות יופיעו כשמשתמשים יוסיפו אותן" />
              }
              renderItem={({ item }) => (
                <View
                  style={[
                    styles.tagAdminRow,
                    { backgroundColor: theme.card, borderColor: theme.cardBorder },
                  ]}
                >
                  <Pressable
                    hitSlop={10}
                    accessibilityRole="button"
                    accessibilityLabel={`מחיקת תגית ${item.name}`}
                    onPress={() => {
                      notify.confirm(
                        "מחיקת תגית",
                        `האם למחוק את התגית #${item.name}?`,
                        () => deleteTag.mutate(item.id),
                        "מחק"
                      );
                    }}
                  >
                    <Trash2 size={16} color={theme.danger} />
                  </Pressable>

                  <Text style={[styles.tagAdminName, { color: theme.primary }]}>
                    #{item.name} ({item.count || 0} קופונים)
                  </Text>
                </View>
              )}
            />
            )}
          </View>
        ) : null}

        {/* Tab 4: Messages */}
        {activeTab === "messages" ? (
          <View style={styles.tabContent}>
            <View
              style={[
                styles.broadcastBox,
                { backgroundColor: theme.card, borderColor: theme.cardBorder },
              ]}
            >
              <Input
                label="שליחת הודעת מערכת (Broadcast)"
                placeholder="הקלד הודעה לכל המשתמשים…"
                value={messageText}
                onChangeText={setMessageText}
              />
              <Button
                title="שלח הודעה"
                onPress={handleSendMessage}
                loading={createMessage.isPending}
                icon={<Send size={16} color="#ffffff" />}
              />
            </View>

            {loadingMessages && messages.length === 0 ? (
              <AdminLoading label="טוען הודעות…" />
            ) : errorMessages && messages.length === 0 ? (
              <EmptyState
                visual={null}
                icon={<RefreshCw size={24} color={theme.danger} />}
                title="לא הצלחנו לטעון הודעות"
                subtitle="נסו שוב בעוד רגע"
                actionTitle="נסה שוב"
                onAction={() => void refetchMessages()}
              />
            ) : (
            <FlashList
              data={messages}
              keyExtractor={(m) => String(m.id)}
              contentContainerStyle={{ paddingBottom: 24 }}
              ListEmptyComponent={
                <EmptyState visual={null} title="אין הודעות מערכת" subtitle="הודעות שנשלחו יופיעו כאן" />
              }
              renderItem={({ item }) => (
                <View
                  style={[
                    styles.messageCard,
                    { backgroundColor: theme.card, borderColor: theme.cardBorder },
                  ]}
                >
                  <Pressable
                    hitSlop={10}
                    accessibilityRole="button"
                    accessibilityLabel="מחיקת הודעה"
                    onPress={() => {
                      notify.confirm(
                        "מחיקת הודעה",
                        "למחוק את הודעת המערכת הזו?",
                        () => deleteMessage.mutate(item.id),
                        "מחק"
                      );
                    }}
                    style={{ alignSelf: "flex-start" }}
                  >
                    <Trash2 size={16} color={theme.danger} />
                  </Pressable>
                  <Text style={[styles.msgText, { color: theme.text }]}>
                    {item.message_text}
                  </Text>
                  <Text style={[styles.msgDate, { color: theme.textMuted }]}>
                    {new Date(item.created_at || Date.now()).toLocaleDateString("he-IL")}
                  </Text>
                </View>
              )}
            />
            )}
          </View>
        ) : null}
      </View>

      {/* Add Company Modal */}
      <Modal
        visible={isCompanyModalOpen}
        onClose={() => setIsCompanyModalOpen(false)}
        title="הוספת חברה / רשת חדשה"
      >
        <View style={{ paddingVertical: 6 }}>
          <Input
            label="שם החברה *"
            placeholder="למשל: סופר פארם"
            value={newCompanyName}
            onChangeText={setNewCompanyName}
          />
          <Input
            label="שם קובץ לוגו / קישור"
            placeholder="super_pharm.png או https://..."
            value={newCompanyLogo}
            onChangeText={setNewCompanyLogo}
          />
          <Button
            title="שמור חברה"
            onPress={handleAddCompany}
            loading={upsertCompany.isPending}
            style={{ marginTop: 10 }}
          />
        </View>
      </Modal>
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
    paddingTop: 10,
  },
  tabsRailWrap: {
    marginHorizontal: -16,
    marginBottom: 12,
  },
  tabsRail: {
    flexDirection: rowStart,
    gap: 8,
    paddingHorizontal: 16,
  },
  tabPill: {
    minHeight: 36,
    paddingHorizontal: 16,
    justifyContent: "center",
    borderRadius: 999,
    borderWidth: 1,
  },
  tabPillText: {
    fontFamily: fonts.bodyBold,
    fontSize: 13,
    fontWeight: "700",
    writingDirection: "rtl",
  },
  tabContent: {
    flex: 1,
  },
  searchBar: {
    flexDirection: rowStart,
    alignItems: "center",
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    height: 46,
    marginBottom: 12,
    gap: 8,
  },
  searchInput: {
    fontFamily: fonts.body,
    flex: 1,
    height: "100%",
    fontSize: 14,
    textAlign: "right",
    writingDirection: "rtl",
  },
  userCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 8,
  },
  userInfoCol: {
    alignItems: "flex-end",
    flex: 1,
  },
  userName: {
    fontFamily: fonts.bodyBold,
    fontSize: 15,
    fontWeight: "700",
  },
  userEmail: {
    fontFamily: fonts.body,
    fontSize: 12,
    marginTop: 4,
  },
  userRoleBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  userRoleText: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
    fontWeight: "700",
  },
  companyAdminRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 8,
  },
  companyAdminInfo: {
    flexDirection: rowStart,
    alignItems: "center",
    gap: 10,
  },
  adminLogo: {
    width: 32,
    height: 32,
    borderRadius: 8,
  },
  companyAdminName: {
    fontFamily: fonts.bodyBold,
    fontSize: 14,
    fontWeight: "700",
  },
  tagAdminRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 8,
  },
  tagAdminName: {
    fontFamily: fonts.bodyBold,
    fontSize: 14,
    fontWeight: "700",
  },
  broadcastBox: {
    padding: 16,
    borderRadius: radii.cardLg,
    borderWidth: 1,
    marginBottom: 14,
  },
  messageCard: {
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 8,
    alignItems: "flex-end",
  },
  msgText: {
    fontFamily: fonts.bodyMedium,
    fontSize: 14,
    fontWeight: "600",
    marginTop: 6,
    textAlign: "right",
  },
  msgDate: {
    fontFamily: fonts.body,
    fontSize: 11,
    marginTop: 4,
  },
  debugCard: {
    padding: 16,
    borderRadius: radii.cardLg,
    borderWidth: 1,
    alignItems: "flex-end",
  },
  debugTitle: {
    fontFamily: fonts.display,
    fontSize: 16,
    fontWeight: "800",
    textAlign: "right",
  },
  debugBody: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 19,
    marginTop: 6,
    textAlign: "right",
    writingDirection: "rtl",
  },
});
