import {AiConsentSettings} from "@/components/settings/AiConsentSettings";
import React from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
} from "react-native";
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
} from "lucide-react-native";
import { useAuth } from "@/contexts/AuthContext";
import { useAppTheme } from "@/contexts/ThemeContext";
import { useContentStyle } from "@/hooks/useResponsive";
import { useBiometricAuth } from "@/hooks/useBiometricAuth";
import { useExportAccount, useDeleteAccount } from "@/hooks/useConsent";
import { useMyReferralStatus } from "@/hooks/useReferral";
import { fonts, radii, shadows } from "@/lib/theme";
import { AppSwitch } from "@/components/ui/AppSwitch";
import { notify } from "@/lib/notify";
import { useNearbyEnabled } from "@/lib/nearbyPreference";
import { isWidgetSupported } from "../../../modules/coupon-widget";
import { useProfile } from "@/hooks/useProfile";
import { ProfileAvatar } from "@/components/profile/ProfileAvatar";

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

  const handleSignOut = () => {
    notify.confirm(
      "התנתקות מהחשבון",
      "האם אתה בטוח שברצונך להתנתק מהאפליקציה?",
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
        <AiConsentSettings/>
        <TouchableOpacity accessibilityRole="button" onPress={() => router.push("/agent-connections")} style={{padding:18,marginBottom:20,borderRadius:14,borderWidth:1,borderColor:theme.border,backgroundColor:theme.card}}><Text style={{fontFamily:fonts.bodyBold,fontSize:17,color:theme.text,textAlign:"right"}}>חיבור סוכן אישי והרשאות גישה</Text></TouchableOpacity>
        {/* User Profile Card */}
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => router.push("/profile")}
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
              <View style={[styles.adminTag, { backgroundColor: "rgba(16, 185, 129, 0.15)" }]}>
                <Text style={[styles.adminTagText, { color: theme.primary }]}>
                  מנהל מערכת
                </Text>
              </View>
            ) : null}
          </View>

          <ProfileAvatar value={profile?.profile_image} size={54} />
        </TouchableOpacity>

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
              <TouchableOpacity
                onPress={() => router.push("/admin")}
                style={styles.menuItem}
              >
                <ChevronLeft size={18} color={theme.textMuted} />
                <View style={styles.menuItemLabelGroup}>
                  <Text style={[styles.menuItemText, { color: theme.text }]}>
                    פאנל ניהול
                  </Text>
                  <Shield size={20} color={theme.primary} />
                </View>
              </TouchableOpacity>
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
              <AppSwitch value={nearbyEnabled} onValueChange={setNearbyEnabled} />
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
            <TouchableOpacity
              onPress={() => router.push("/statistics")}
              style={[styles.menuItem, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}
            >
              <ChevronLeft size={18} color={theme.textMuted} />
              <View style={styles.menuItemLabelGroup}>
                <Text style={[styles.menuItemText, { color: theme.text }]}>
                  סטטיסטיקה
                </Text>
                <BarChart3 size={20} color={theme.textMuted} />
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => router.push("/sold-coupons")}
              style={[styles.menuItem, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}
            >
              <ChevronLeft size={18} color={theme.textMuted} />
              <View style={styles.menuItemLabelGroup}>
                <Text style={[styles.menuItemText, { color: theme.text }]}>קופונים שמכרתי</Text>
                <BadgeDollarSign size={20} color={theme.textMuted} />
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => router.push("/where-bought")}
              style={[styles.menuItem, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}
            >
              <ChevronLeft size={18} color={theme.textMuted} />
              <View style={styles.menuItemLabelGroup}>
                <Text style={[styles.menuItemText, { color: theme.text }]}>
                  איפה קניתי
                </Text>
                <MapPinned size={20} color={theme.textMuted} />
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => router.push("/recently-deleted")}
              style={[styles.menuItem, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}
            >
              <ChevronLeft size={18} color={theme.textMuted} />
              <View style={styles.menuItemLabelGroup}>
                <Text style={[styles.menuItemText, { color: theme.text }]}>
                  נמחקו לאחרונה
                </Text>
                <Trash2 size={20} color={theme.textMuted} />
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => router.push("/sharing")}
              style={[styles.menuItem, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}
            >
              <ChevronLeft size={18} color={theme.textMuted} />
              <View style={styles.menuItemLabelGroup}>
                <Text style={[styles.menuItemText, { color: theme.text }]}>
                  שיתופים
                </Text>
                <Share2 size={20} color={theme.textMuted} />
              </View>
            </TouchableOpacity>

            {referral ? (
              <TouchableOpacity
                onPress={() => router.push("/invite")}
                style={[styles.menuItem, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}
              >
                <ChevronLeft size={18} color={theme.textMuted} />
                <View style={styles.menuItemLabelGroup}>
                  <Text style={[styles.menuItemText, { color: theme.text }]}>
                    הזמנת חברים
                  </Text>
                  <UserPlus size={20} color={theme.textMuted} />
                </View>
              </TouchableOpacity>
            ) : null}

            {/* Notification preferences */}
            <TouchableOpacity
              onPress={() => router.push("/notification-settings")}
              style={[styles.menuItem, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}
            >
              <ChevronLeft size={18} color={theme.textMuted} />
              <View style={styles.menuItemLabelGroup}>
                <Text style={[styles.menuItemText, { color: theme.text }]}>
                  התראות
                </Text>
                <Bell size={20} color={theme.textMuted} />
              </View>
            </TouchableOpacity>

            {/* Home-screen widget is available only in native app builds. */}
            {isWidgetSupported ? (
              <TouchableOpacity
                onPress={() => router.push("/widget-settings")}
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
              </TouchableOpacity>
            ) : null}
          </View>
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
            <TouchableOpacity
              onPress={() => router.push("/about")}
              style={styles.menuItem}
            >
              <ChevronLeft size={18} color={theme.textMuted} />
              <View style={styles.menuItemLabelGroup}>
                <Text style={[styles.menuItemText, { color: theme.text }]}>
                  אודות קופון מאסטר
                </Text>
                <HelpCircle size={20} color={theme.textMuted} />
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => router.push("/faq")}
              style={[styles.menuItem, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}
            >
              <ChevronLeft size={18} color={theme.textMuted} />
              <View style={styles.menuItemLabelGroup}>
                <Text style={[styles.menuItemText, { color: theme.text }]}>
                  שאלות נפוצות
                </Text>
                <FileText size={20} color={theme.textMuted} />
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => router.push("/privacy")}
              style={[styles.menuItem, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}
            >
              <ChevronLeft size={18} color={theme.textMuted} />
              <View style={styles.menuItemLabelGroup}>
                <Text style={[styles.menuItemText, { color: theme.text }]}>
                  מדיניות הפרטיות
                </Text>
                <Lock size={20} color={theme.textMuted} />
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => router.push("/issues")}
              style={[styles.menuItem, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}
            >
              <ChevronLeft size={18} color={theme.textMuted} />
              <View style={styles.menuItemLabelGroup}>
                <Text style={[styles.menuItemText, { color: theme.text }]}>
                  דיווח על תקלה / פנייה
                </Text>
                <AlertCircle size={20} color={theme.textMuted} />
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => router.push("/terms")}
              style={[styles.menuItem, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}
            >
              <ChevronLeft size={18} color={theme.textMuted} />
              <View style={styles.menuItemLabelGroup}>
                <Text style={[styles.menuItemText, { color: theme.text }]}>תנאי שימוש</Text>
                <FileText size={20} color={theme.textMuted} />
              </View>
            </TouchableOpacity>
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
            <TouchableOpacity
              onPress={handleExportData}
              testID="account-export"
              disabled={exportAccount.isPending}
              style={styles.menuItem}
            >
              <ChevronLeft size={18} color={theme.textMuted} />
              <View style={styles.menuItemLabelGroup}>
                <Text style={[styles.menuItemText, { color: theme.text }]}>
                  {exportAccount.isPending ? "מכין קובץ..." : "הורדת המידע שלי"}
                </Text>
                <Download size={20} color={theme.textMuted} />
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleDeleteAccount}
              testID="account-delete"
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
            </TouchableOpacity>
          </View>
        </View>

        {/* Sign Out */}
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={handleSignOut}
          style={[styles.signOutBtn, { backgroundColor: "rgba(239, 68, 68, 0.12)" }]}
        >
          <LogOut size={18} color={theme.danger} />
          <Text style={[styles.signOutText, { color: theme.danger }]}>
            התנתק מהחשבון
          </Text>
        </TouchableOpacity>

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
    fontWeight: "800",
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
    paddingBottom: 40,
  },
  profileCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 14,
    borderRadius: 22,
    borderWidth: 1,
    marginBottom: 20,
  },
  profileInfo: {
    flex: 1,
    alignItems: "flex-end",
    marginRight: 14,
  },
  profileName: {
    fontSize: 17,
    fontWeight: "800",
  },
  profileEmail: {
    fontSize: 13,
    marginTop: 2,
  },
  adminTag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    marginTop: 6,
  },
  adminTagText: {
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
    fontWeight: "800",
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
    borderRadius: 20,
    borderWidth: 1,
    overflow: "hidden",
  },
  menuItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  menuItemLabelGroup: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 12,
  },
  menuItemText: {
    fontSize: 14,
    fontWeight: "600",
  },
  signOutBtn: {
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 14,
    borderRadius: 16,
    gap: 8,
    marginTop: 8,
    marginBottom: 16,
  },
  signOutText: {
    fontSize: 14,
    fontWeight: "800",
  },
  versionText: {
    fontSize: 12,
    textAlign: "center",
  },
});
