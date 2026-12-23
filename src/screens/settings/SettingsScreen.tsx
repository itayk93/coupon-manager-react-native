import {AiConsentSettings} from "@/components/settings/AiConsentSettings";
import React from "react";
import { Platform, View, StyleSheet, ScrollView, Pressable } from 'react-native';
import * as Location from "expo-location";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import {
  User,
  Shield,
  Bell,
  HelpCircle,
  FileText,
  AlertCircle,
  LogOut,
  ChevronLeft,
  Settings as SettingsIcon,
  Lock,
  Share2,
  ShieldCheck,
  LayoutGrid,
  BarChart3,
  MapPinned,
  Trash2,
  UserPlus,
  Download,
  BadgeDollarSign,
  Bot,
} from "lucide-react-native";
import { usePendingOps } from "@/hooks/usePendingOps";
import { useAuth } from "@/contexts/AuthContext";
import { useAppTheme } from "@/contexts/ThemeContext";
import { useContentStyle } from "@/hooks/useResponsive";
import { useBiometricAuth } from "@/hooks/useBiometricAuth";
import { useExportAccount, useDeleteAccount } from "@/hooks/useConsent";
import { useMyReferralStatus } from "@/hooks/useReferral";
import { REFERRAL_PROGRAM_AVAILABLE } from "@/lib/referralAvailability";
import { fonts, radii, shadows } from "@/lib/theme";
import { rowEnd, rowStart } from "@/lib/rtl";
import { AppSwitch } from "@/components/ui/AppSwitch";
import { notify } from "@/lib/notify";
import { useNearbyEnabled } from "@/lib/nearbyPreference";
import { isWidgetSupported } from "../../../modules/coupon-widget";
import { useProfile } from "@/hooks/useProfile";
import { ProfileAvatar } from "@/components/profile/ProfileAvatar";
import { AppText as Text } from '@/components/AppText';

export function SettingsScreen() {
  const router = useRouter();
  const { theme } = useAppTheme();
  const contentStyle = useContentStyle("reading");
  const { user, isAdmin, signOut } = useAuth();
  const { data: profile } = useProfile();
  const biometric = useBiometricAuth();
  // Absent for anyone outside a referral chain, which is how the pilot stays
  // closed without a feature flag to remember to turn off later.
  const { data: referral } = useMyReferralStatus();
  const exportAccount = useExportAccount();
  const deleteAccount = useDeleteAccount();

  const handleExportData = () => {
    if (exportAccount.isPending) return;
    notify.success("מכינים את הקובץ", "עוד רגע ייפתח חלון שיתוף עם כל המידע שלך.");
    exportAccount.mutate();
  };

  const handleDeleteAccount = () => {
    notify.confirm(
      "מחיקת החשבון",
      "כל הקופונים, ההיסטוריה, ההגדרות והפרטים שלך יימחקו לצמיתות ומיד. אי אפשר לבטל.",
      () => deleteAccount.mutate(),
      "מחק את החשבון",
    );
  };

  const [nearbyEnabled, setNearbyEnabled] = useNearbyEnabled();

  const handleToggleNearby = async (next: boolean) => {
    if (next && Platform.OS !== "web") {
      const permission = await Location.requestForegroundPermissionsAsync().catch(() => null);
      if (!permission?.granted) {
        notify.error("אין גישה למיקום", "כדי לקבל תזכורת ליד חנות, צריך לאפשר מיקום בהגדרות המכשיר.");
        return;
      }
    }
    setNearbyEnabled(next);
  };

  const handleToggleBiometric = async (next: boolean) => {
    if (!next) {
      await biometric.disable();
      return;
    }
    // Prove the device can actually authenticate before turning the lock on,
    // otherwise the user could lock themselves out of their own wallet.
    const ok = await biometric.authenticate("הפעלת נעילה ביומטרית");
    if (!ok) return;
    await biometric.enable(user?.email || "");
  };

  const waiting = usePendingOps().length;
  const handleSignOut = () => {
    notify.confirm(
      "התנתקות מהחשבון",
      waiting
        ? `יש ${waiting === 1 ? "פעולה אחת שנשמרה" : `${waiting} פעולות שנשמרו`} בטלפון ועוד לא בחשבון. התנתקות עכשיו תמחק ${waiting === 1 ? "אותה" : "אותן"}. כדאי להתחבר קודם לאינטרנט.`
        : "האם אתה בטוח שברצונך להתנתק מהאפליקציה?",
      async () => {
        await signOut();
      },
      "התנתק"
    );
  };

  const displayName =
    `${user?.first_name || ""} ${user?.last_name || ""}`.trim() ||
    user?.email ||
    "משתמש";

  return (
    <SafeAreaView edges={["top"]} style={[styles.safeArea, { backgroundColor: theme.background }]}>
      <Text style={[styles.pageTitle, { color: theme.text }]}>חשבון</Text>

      <ScrollView
        style={styles.container}
        contentContainerStyle={[styles.scrollContent, contentStyle]}
        showsVerticalScrollIndicator={false}
      >
        {/* User Profile Card */}
        <Pressable
          onPress={() => router.push("/profile")}
          accessibilityRole="button"
          accessibilityLabel={`פרופיל: ${displayName}`}
          style={[
            styles.profileCard,
            {
              backgroundColor: theme.card,
              borderColor: theme.cardBorder,
            },
          ]}
        >
          <ChevronLeft size={20} color={theme.textMuted} />

          <View style={styles.profileInfo}>
            <Text style={[styles.profileName, { color: theme.text }]}>
              {displayName}
            </Text>
            <Text style={[styles.profileEmail, { color: theme.textMuted }]}>
              {user?.email}
            </Text>
            {isAdmin ? (
              <View style={[styles.adminTag, { backgroundColor: theme.primaryTint }]}>
                <Text style={[styles.adminTagText, { color: theme.primaryDark }]}>
                  מנהל מערכת
                </Text>
              </View>
            ) : null}
          </View>

          <ProfileAvatar value={profile?.profile_image} size={54} />
        </Pressable>

        {/* Admin Dashboard Entry (if Admin) */}
        {isAdmin ? (
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: theme.textMuted }]}>
              ניהול מערכת
            </Text>
            <View
              style={[
                styles.menuGroup,
                {
                  backgroundColor: theme.card,
                  borderColor: theme.cardBorder,
                },
              ]}
            >
              <Pressable
                onPress={() => router.push("/admin")}
                accessibilityRole="button"
                accessibilityLabel="פאנל ניהול"
                style={styles.menuItem}
              >
                <ChevronLeft size={18} color={theme.textMuted} />
                <View style={styles.menuItemLabelGroup}>
                  <Text style={[styles.menuItemText, { color: theme.text }]}>
                    פאנל ניהול
                  </Text>
                  <Shield size={20} color={theme.primary} />
                </View>
              </Pressable>
            </View>
          </View>
        ) : null}

        {/* General Preferences */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: theme.textMuted }]}>
            העדפות תצוגה
          </Text>
          <View
            style={[
              styles.menuGroup,
              {
                backgroundColor: theme.card,
                borderColor: theme.cardBorder,
              },
            ]}
          >

            {biometric.isAvailable ? (
              <View style={[styles.menuItem, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}>
                <AppSwitch
                  value={biometric.isEnabled}
                  onValueChange={handleToggleBiometric}
                  accessibilityLabel={`נעילה עם ${biometric.label}`}
                />
                <View style={styles.menuItemLabelGroup}>
                  <Text style={[styles.menuItemText, { color: theme.text }]}>
                    נעילה עם {biometric.label}
                  </Text>
                  <ShieldCheck size={20} color={theme.textMuted} />
                </View>
              </View>
            ) : null}

            <View style={[styles.menuItem, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}>
              <AppSwitch
                value={nearbyEnabled}
                onValueChange={(next) => void handleToggleNearby(next)}
                accessibilityLabel="תזכורת כשאני ליד חנות"
              />
              <View style={styles.menuItemLabelGroup}>
                <Text style={[styles.menuItemText, { color: theme.text }]}>
                  תזכורת כשאני ליד חנות
                </Text>
                <MapPinned size={20} color={theme.textMuted} />
              </View>
            </View>

            {/* The screens people navigate to deliberately, grouped: they are
                destinations someone chooses, not places passed through on the
                way to something else. */}
            <Pressable
              onPress={() => router.push("/statistics")}
              accessibilityRole="button"
              accessibilityLabel="סטטיסטיקה"
              style={[styles.menuItem, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}
            >
              <ChevronLeft size={18} color={theme.textMuted} />
              <View style={styles.menuItemLabelGroup}>
                <Text style={[styles.menuItemText, { color: theme.text }]}>
                  סטטיסטיקה
                </Text>
                <BarChart3 size={20} color={theme.textMuted} />
              </View>
            </Pressable>

            <Pressable
              onPress={() => router.push("/sold-coupons")}
              accessibilityRole="button"
              accessibilityLabel="קופונים שמכרתי"
              style={[styles.menuItem, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}
            >
              <ChevronLeft size={18} color={theme.textMuted} />
              <View style={styles.menuItemLabelGroup}>
                <Text style={[styles.menuItemText, { color: theme.text }]}>קופונים שמכרתי</Text>
                <BadgeDollarSign size={20} color={theme.textMuted} />
              </View>
            </Pressable>

            <Pressable
              onPress={() => router.push("/where-bought")}
              accessibilityRole="button"
              accessibilityLabel="איפה קניתי"
              style={[styles.menuItem, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}
            >
              <ChevronLeft size={18} color={theme.textMuted} />
              <View style={styles.menuItemLabelGroup}>
                <Text style={[styles.menuItemText, { color: theme.text }]}>
                  איפה קניתי
                </Text>
                <MapPinned size={20} color={theme.textMuted} />
              </View>
            </Pressable>

            <Pressable
              onPress={() => router.push("/recently-deleted")}
              accessibilityRole="button"
              accessibilityLabel="נמחקו לאחרונה"
              style={[styles.menuItem, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}
            >
              <ChevronLeft size={18} color={theme.textMuted} />
              <View style={styles.menuItemLabelGroup}>
                <Text style={[styles.menuItemText, { color: theme.text }]}>
                  נמחקו לאחרונה
                </Text>
                <Trash2 size={20} color={theme.textMuted} />
              </View>
            </Pressable>

            <Pressable
              onPress={() => router.push("/sharing")}
              accessibilityRole="button"
              accessibilityLabel="שיתופים"
              style={[styles.menuItem, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}
            >
              <ChevronLeft size={18} color={theme.textMuted} />
              <View style={styles.menuItemLabelGroup}>
                <Text style={[styles.menuItemText, { color: theme.text }]}>
                  שיתופים
                </Text>
                <Share2 size={20} color={theme.textMuted} />
              </View>
            </Pressable>

            {REFERRAL_PROGRAM_AVAILABLE && referral ? (
              <Pressable
                onPress={() => router.push("/invite")}
                accessibilityRole="button"
                accessibilityLabel="הזמנת חברים"
                style={[styles.menuItem, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}
              >
                <ChevronLeft size={18} color={theme.textMuted} />
                <View style={styles.menuItemLabelGroup}>
                  <Text style={[styles.menuItemText, { color: theme.text }]}>
                    הזמנת חברים
                  </Text>
                  <UserPlus size={20} color={theme.textMuted} />
                </View>
              </Pressable>
            ) : null}

            {/* Notification preferences */}
            <Pressable
              onPress={() => router.push("/notification-settings")}
              accessibilityRole="button"
              accessibilityLabel="התראות"
              style={[styles.menuItem, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}
            >
              <ChevronLeft size={18} color={theme.textMuted} />
              <View style={styles.menuItemLabelGroup}>
                <Text style={[styles.menuItemText, { color: theme.text }]}>
                  התראות
                </Text>
                <Bell size={20} color={theme.textMuted} />
              </View>
            </Pressable>

            {/* Home-screen widget is available only in native app builds. */}
            {isWidgetSupported ? (
              <Pressable
                onPress={() => router.push("/widget-settings")}
                accessibilityRole="button"
                accessibilityLabel="ווידג'ט מסך הבית"
                style={[
                  styles.menuItem,
                  {
                    borderTopWidth: StyleSheet.hairlineWidth,
                    borderTopColor: theme.border,
                  },
                ]}
              >
                <ChevronLeft size={18} color={theme.textMuted} />
                <View style={styles.menuItemLabelGroup}>
                  <Text style={[styles.menuItemText, { color: theme.text }]}>
                    ווידג'ט מסך הבית
                  </Text>
                  <LayoutGrid size={20} color={theme.textMuted} />
                </View>
              </Pressable>
            ) : null}
          </View>
        </View>

        {/* AI & External Agents */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: theme.textMuted }]}>
            סוכנים חיצוניים ו-AI
          </Text>
          <View
            style={[
              styles.menuGroup,
              {
                backgroundColor: theme.card,
                borderColor: theme.cardBorder,
                marginBottom: 12,
              },
            ]}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="חיבור סוכן אישי והרשאות גישה"
              onPress={() => router.push("/agent-connections")}
              style={styles.menuItem}
            >
              <ChevronLeft size={18} color={theme.textMuted} />
              <View style={styles.menuItemLabelGroup}>
                <Text style={[styles.menuItemText, { color: theme.text }]}>
                  חיבור סוכן אישי והרשאות גישה
                </Text>
                <Bot size={20} color={theme.textMuted} />
              </View>
            </Pressable>
          </View>
          <AiConsentSettings />
        </View>

        {/* Help & Content */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: theme.textMuted }]}>
            מידע ותמיכה
          </Text>
          <View
            style={[
              styles.menuGroup,
              {
                backgroundColor: theme.card,
                borderColor: theme.cardBorder,
              },
            ]}
          >
            <Pressable
              onPress={() => router.push("/about")}
              accessibilityRole="button"
              accessibilityLabel="אודות קופון מאסטר"
              style={styles.menuItem}
            >
              <ChevronLeft size={18} color={theme.textMuted} />
              <View style={styles.menuItemLabelGroup}>
                <Text style={[styles.menuItemText, { color: theme.text }]}>
                  אודות קופון מאסטר
                </Text>
                <HelpCircle size={20} color={theme.textMuted} />
              </View>
            </Pressable>

            <Pressable
              onPress={() => router.push("/faq")}
              accessibilityRole="button"
              accessibilityLabel="שאלות נפוצות"
              style={[styles.menuItem, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}
            >
              <ChevronLeft size={18} color={theme.textMuted} />
              <View style={styles.menuItemLabelGroup}>
                <Text style={[styles.menuItemText, { color: theme.text }]}>
                  שאלות נפוצות
                </Text>
                <FileText size={20} color={theme.textMuted} />
              </View>
            </Pressable>

            <Pressable
              onPress={() => router.push("/privacy")}
              accessibilityRole="button"
              accessibilityLabel="מדיניות הפרטיות"
              style={[styles.menuItem, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}
            >
              <ChevronLeft size={18} color={theme.textMuted} />
              <View style={styles.menuItemLabelGroup}>
                <Text style={[styles.menuItemText, { color: theme.text }]}>
                  מדיניות הפרטיות
                </Text>
                <Lock size={20} color={theme.textMuted} />
              </View>
            </Pressable>

            <Pressable
              onPress={() => router.push("/issues")}
              accessibilityRole="button"
              accessibilityLabel="דיווח על תקלה או פנייה"
              style={[styles.menuItem, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}
            >
              <ChevronLeft size={18} color={theme.textMuted} />
              <View style={styles.menuItemLabelGroup}>
                <Text style={[styles.menuItemText, { color: theme.text }]}>
                  דיווח על תקלה / פנייה
                </Text>
                <AlertCircle size={20} color={theme.textMuted} />
              </View>
            </Pressable>

            <Pressable
              onPress={() => router.push("/terms")}
              accessibilityRole="button"
              accessibilityLabel="תנאי שימוש"
              style={[styles.menuItem, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}
            >
              <ChevronLeft size={18} color={theme.textMuted} />
              <View style={styles.menuItemLabelGroup}>
                <Text style={[styles.menuItemText, { color: theme.text }]}>תנאי שימוש</Text>
                <FileText size={20} color={theme.textMuted} />
              </View>
            </Pressable>
          </View>
        </View>

        {/* Account & data — GDPR / חוק הגנת הפרטיות */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: theme.textMuted }]}>
            החשבון והמידע שלי
          </Text>
          <View
            style={[
              styles.menuGroup,
              { backgroundColor: theme.card, borderColor: theme.cardBorder },
            ]}
          >
            <Pressable
              onPress={handleExportData}
              testID="account-export"
              accessibilityRole="button"
              accessibilityLabel="הורדת המידע שלי"
              disabled={exportAccount.isPending}
              style={styles.menuItem}
            >
              <ChevronLeft size={18} color={theme.textMuted} />
              <View style={styles.menuItemLabelGroup}>
                <Text style={[styles.menuItemText, { color: theme.text }]}>
                  {exportAccount.isPending ? "מכין קובץ…" : "הורדת המידע שלי"}
                </Text>
                <Download size={20} color={theme.textMuted} />
              </View>
            </Pressable>

            <Pressable
              onPress={handleDeleteAccount}
              testID="account-delete"
              accessibilityRole="button"
              accessibilityLabel="מחיקת החשבון"
              disabled={deleteAccount.isPending}
              style={[styles.menuItem, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}
            >
              <ChevronLeft size={18} color={theme.danger} />
              <View style={styles.menuItemLabelGroup}>
                <Text style={[styles.menuItemText, { color: theme.danger }]}>
                  מחיקת החשבון
                </Text>
                <Trash2 size={20} color={theme.danger} />
              </View>
            </Pressable>
          </View>
        </View>

        {/* Sign Out */}
        <Pressable
          onPress={handleSignOut}
          accessibilityRole="button"
          accessibilityLabel="התנתק מהחשבון"
          style={[styles.signOutBtn, { backgroundColor: theme.dangerBg }]}
        >
          <LogOut size={18} color={theme.dangerText} />
          <Text style={[styles.signOutText, { color: theme.dangerText }]}>
            התנתק מהחשבון
          </Text>
        </Pressable>

        <Text style={[styles.versionText, { color: theme.textMuted }]}>
          גרסה 1.0.0
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  pageTitle: {
    fontFamily: fonts.display,
    fontSize: 24,
    fontWeight: "700",
    textAlign: "right",
    paddingHorizontal: 16,
    paddingTop: 16,
    marginBottom: 4,
  },
  safeArea: {
    flex: 1,
  },
  container: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    paddingBottom: 120,
  },
  profileCard: {
    flexDirection: rowEnd,
    alignItems: "center",
    justifyContent: "space-between",
    padding: 16,
    borderRadius: radii.hero,
    borderWidth: 1,
    marginBottom: 20,
  },
  profileInfo: {
    flex: 1,
    minWidth: 0,
    alignItems: "flex-end",
    marginRight: 12,
  },
  profileName: {
    fontFamily: fonts.bodyBold,
    fontSize: 17,
    fontWeight: "700",
  },
  profileEmail: {
    fontFamily: fonts.body,
    fontSize: 13,
    marginTop: 2,
  },
  adminTag: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radii.sm,
    marginTop: 6,
  },
  adminTagText: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
    fontWeight: "700",
  },
  avatarCircle: {
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarLetter: {
    fontFamily: fonts.display,
    fontSize: 22,
    fontWeight: "700",
  },
  avatarLetterOnBrand: {
    color: "#ffffff",
  },
  section: {
    marginBottom: 20,
  },
  sectionTitle: {
    fontFamily: fonts.display,
    fontSize: 13,
    fontWeight: "700",
    textAlign: "right",
    marginBottom: 8,
    paddingHorizontal: 4,
  },
  menuGroup: {
    borderRadius: radii.hero,
    borderWidth: 1,
    overflow: "hidden",
  },
  menuItem: {
    flexDirection: rowEnd,
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 48,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  menuItemLabelGroup: {
    flexDirection: rowStart,
    alignItems: "center",
    gap: 12,
  },
  menuItemText: {
    fontFamily: fonts.bodyMedium,
    fontSize: 14,
    fontWeight: "600",
  },
  signOutBtn: {
    flexDirection: rowStart,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 48,
    paddingVertical: 12,
    borderRadius: radii.card,
    gap: 8,
    marginTop: 8,
    marginBottom: 16,
  },
  signOutText: {
    fontFamily: fonts.bodyBold,
    fontSize: 14,
    fontWeight: "700",
  },
  versionText: {
    fontFamily: fonts.body,
    fontSize: 12,
    textAlign: "center",
  },
});
