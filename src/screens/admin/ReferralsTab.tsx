import React, { useMemo, useState } from "react";
import { ActivityIndicator, I18nManager, Share, StyleSheet, Pressable, View } from 'react-native';
import { FlashList } from "@shopify/flash-list";
import * as Clipboard from "expo-clipboard";
import { ChevronLeft, Copy, Plus, RefreshCw, Search, Share2 } from "lucide-react-native";
import { Button } from "@/components/ui/button";
import { AdminLoading } from "@/components/admin/AdminLoading";
import { EmptyState } from "@/components/ui/EmptyState";
import { Modal } from "@/components/ui/Modal";
import { useAppTheme } from "@/contexts/ThemeContext";
import { useManageUsers } from "@/hooks/useAdminManagement";
import {
  useReferralApplications,
  useReviewApplication,
} from "@/hooks/useReferralApplication";
import {
  ReferralCampaignOverview,
  ReferralRow,
  summarizeReferrals,
  useCreateReferralCampaign,
  useMarkRewardPaid,
  useReferralCampaignOverview,
  useReferralRewards,
  useReferralRows,
  useRefreshReferralProgress,
  useSetCampaignActive,
  useSetReferralFraudStatus,
} from "@/hooks/useReferralAdmin";
import { referralShareMessage, referralUrl } from "@/lib/referral";
import { fonts, radii } from "@/lib/theme";
import { AppSwitch } from "@/components/ui/AppSwitch";
import { notify } from "@/lib/notify";
import { AppText as Text, AppTextInput as TextInput } from '@/components/AppText';

/**
 * The referral partners, seen from the inside.
 *
 * Two levels, because there is rarely one partner. The list is every deal at a
 * glance — who is bringing people and who has gone quiet — and opening one
 * gives that partner's progress and the individual people underneath them.
 *
 * Three things this screen deliberately does not do. It never moves money: a
 * reward that has been earned is marked as *delivered* by hand, after the
 * Dream Card or the transfer has actually gone out, so a bug here can only
 * ever produce a wrong number on a screen. It never deletes a referral — a
 * rejected one keeps its row, because "why did this person not count" is a
 * question that gets asked weeks later. And it does not negotiate: every
 * partner is on the same ladder, so there is nothing here to edit.
 */

const APP_BASE_URL = "https://coupons.itaykarkason.com";

/**
 * A row whose first child sits on the right, whichever way the app is laid out.
 *
 * `allowRTL` without `forceRTL` means `I18nManager.isRTL` is false on most
 * installs, and there `row-reverse` puts the first child on the right while
 * `row` puts it on the left — the two swap once RTL does kick in. Reading the
 * direction here is what keeps a heading on the right and its icon on the left
 * either way; the alternative is a screen that is correct only on the phone it
 * was built on. Same guard CouponsListScreen already uses.
 *
 * The rule that goes with it: the thing being named comes first in the JSX,
 * and the icon that acts on it comes second.
 */
const rowStart: "row" | "row-reverse" = I18nManager.isRTL ? "row" : "row-reverse";

const FILTERS = [
  { key: "all", label: "הכל" },
  { key: "registered", label: "הצטרפו" },
  { key: "activated", label: "הופעלו" },
  { key: "retained", label: "נשארו" },
  { key: "review", label: "לבדיקה" },
  { key: "rejected", label: "נפסלו" },
] as const;

type FilterKey = (typeof FILTERS)[number]["key"];

const FRAUD_LABELS: Record<string, string> = {
  duplicate_install: "כמה חשבונות מאותה התקנה",
  reciprocal_referral: "הפניה הדדית",
  ip_burst: "ריבוי הרשמות מאותו IP",
};

const STATUS_BADGE: Record<string, { label: string; color: string }> = {
  registered: { label: "הצטרף", color: "#94a3b8" },
  activated: { label: "הופעל", color: "#0ea5e9" },
  retained: { label: "נשאר", color: "#10b981" },
};

export function ReferralsTab() {
  const [openCampaignId, setOpenCampaignId] = useState<number | null>(null);
  const [tab, setTab] = useState<"partners" | "applications">("partners");
  const { theme } = useAppTheme();

  if (tab === "applications") {
    return (
      <View style={styles.tabContent}>
        <TabSwitcher current={tab} onChange={setTab} theme={theme} />
        <ApplicationsList />
      </View>
    );
  }

  return openCampaignId === null ? (
    <View style={styles.tabContent}>
      <TabSwitcher current={tab} onChange={setTab} theme={theme} />
      <PartnerList onOpen={setOpenCampaignId} />
    </View>
  ) : (
    <PartnerDetail campaignId={openCampaignId} onBack={() => setOpenCampaignId(null)} />
  );
}

function TabSwitcher({
  current,
  onChange,
  theme,
}: {
  current: "partners" | "applications";
  onChange: (t: "partners" | "applications") => void;
  theme: any;
}) {
  const { data: apps = [] } = useReferralApplications();
  const pending = apps.filter((a) => a.status === "pending").length;

  return (
    <View style={[styles.tabSwitcher, { borderColor: theme.border }]}>
      <Pressable
        style={[styles.tabBtn, current === "partners" && { backgroundColor: theme.primary }]}
        onPress={() => onChange("partners")}
      >
        <Text style={[styles.tabBtnText, { color: current === "partners" ? "#fff" : theme.text }]}>
          שותפים
        </Text>
      </Pressable>
      <Pressable
        style={[styles.tabBtn, current === "applications" && { backgroundColor: theme.primary }]}
        onPress={() => onChange("applications")}
      >
        <Text style={[styles.tabBtnText, { color: current === "applications" ? "#fff" : theme.text }]}>
          בקשות{pending > 0 ? ` (${pending})` : ""}
        </Text>
      </Pressable>
    </View>
  );
}

function ApplicationsList() {
  const { theme } = useAppTheme();
  const { data: apps = [], isLoading } = useReferralApplications();
  const review = useReviewApplication();
  const [noteId, setNoteId] = useState<number | null>(null);
  const [note, setNote] = useState("");

  if (isLoading) {
    return (
      <AdminLoading label="טוען נתוני הפניות" />
    );
  }

  const statusColor: Record<string, string> = {
    pending: "#f59e0b",
    approved: "#10b981",
    rejected: "#ef4444",
  };
  const statusLabel: Record<string, string> = {
    pending: "ממתין",
    approved: "אושר",
    rejected: "נדחה",
  };

  return (
    <FlashList
      data={apps}
      keyExtractor={(a) => String(a.id)}
      contentContainerStyle={{ padding: 16, gap: 12 }}
      ListEmptyComponent={
        <EmptyState title="אין בקשות חדשות" subtitle="בקשות הצטרפות לתוכנית השותפים יופיעו כאן." />
      }
      renderItem={({ item }) => (
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}>
          <View style={styles.cardHead}>
            <Text style={[styles.cardTitle, { color: theme.text }]}>{item.full_name}</Text>
            <Text style={[styles.badge, { color: statusColor[item.status] }]}>
              {statusLabel[item.status]}
            </Text>
          </View>
          <Text style={[styles.rowMeta, { color: theme.textMuted }]}>{item.email}</Text>
          {item.phone ? (
            <Text style={[styles.rowMeta, { color: theme.textMuted }]}>{item.phone}</Text>
          ) : null}
          {item.reason ? (
            <Text style={[styles.rowMeta, { color: theme.text, marginTop: 4 }]}>{item.reason}</Text>
          ) : null}
          <Text style={[styles.rowMeta, { color: theme.textMuted, marginTop: 4 }]}>
            {formatDate(item.created_at)}
          </Text>

          {item.status === "pending" ? (
            <View style={{ gap: 8, marginTop: 8 }}>
              {noteId === item.id ? (
                <TextInput
                  placeholder="הערה (אופציונלי)..."
                  placeholderTextColor={theme.textMuted}
                  value={note}
                  onChangeText={setNote}
                  style={[styles.noteInput, { color: theme.text, borderColor: theme.border }]}
                />
              ) : null}
              <View style={styles.actionRow}>
                <Button
                  title="אשר"
                  size="sm"
                  onPress={() => {
                    review.mutate({ id: item.id, status: "approved", note: note || undefined });
                    setNoteId(null);
                    setNote("");
                  }}
                  disabled={review.isPending}
                />
                <Button
                  title="דחה"
                  size="sm"
                  variant="outline"
                  onPress={() => {
                    if (noteId !== item.id) {
                      setNoteId(item.id);
                      return;
                    }
                    review.mutate({ id: item.id, status: "rejected", note: note || undefined });
                    setNoteId(null);
                    setNote("");
                  }}
                  disabled={review.isPending}
                />
              </View>
            </View>
          ) : null}

          {item.review_note ? (
            <Text style={[styles.rowMeta, { color: theme.textMuted }]}>
              הערה: {item.review_note}
            </Text>
          ) : null}
        </View>
      )}
    />
  );
}

/* ------------------------------------------------------------------ list */

function PartnerList({ onOpen }: { onOpen: (id: number) => void }) {
  const { theme } = useAppTheme();
  const { data: partners = [], isLoading } = useReferralCampaignOverview();
  const createCampaign = useCreateReferralCampaign();
  const refresh = useRefreshReferralProgress();

  const [isCreating, setIsCreating] = useState(false);
  const [userSearch, setUserSearch] = useState("");
  const { data: candidates = [], isLoading: loadingUsers } = useManageUsers(userSearch);

  // Held after creation so the link can be handed over immediately — the code
  // is the whole deliverable, and going back to look it up is a step nobody
  // should have to take.
  const [issued, setIssued] = useState<{ code: string; partnerName: string } | null>(null);

  if (isLoading) {
    return (
      <AdminLoading label="טוען שותפים" />
    );
  }

  return (
    <View style={styles.tabContent}>
      <FlashList
        data={partners}
        keyExtractor={(partner) => String(partner.id)}
        contentContainerStyle={{ paddingBottom: 24 }}
        ListHeaderComponent={
          <View style={{ gap: 10, marginBottom: 4 }}>
            <Button
              title="שותף חדש"
              icon={<Plus size={18} color="#ffffff" />}
              onPress={() => {
                setUserSearch("");
                setIsCreating(true);
              }}
            />
            <Pressable
              onPress={() => refresh.mutate({ campaignId: null })}
              disabled={refresh.isPending}
              style={styles.refreshRow}
            >
              <Text style={[styles.refreshText, { color: theme.textMuted }]}>
                חשב מחדש את כל הקמפיינים
              </Text>
              <RefreshCw size={14} color={theme.textMuted} />
            </Pressable>
          </View>
        }
        ListEmptyComponent={
          <EmptyState title="עדיין אין שותפים" subtitle="יצירת שותף חדש תנפיק עבורו קישור אישי." actionTitle="שותף חדש" onAction={() => setIsCreating(true)} />
        }
        renderItem={({ item }) => <PartnerCard partner={item} onOpen={() => onOpen(item.id)} />}
      />

      <Modal
        visible={isCreating}
        onClose={() => setIsCreating(false)}
        title="שותף חדש"
        subtitle="בחר משתמש קיים. הקישור נוצר אקראית ואינו נושא את שמו."
      >
        <View style={{ gap: 10 }}>
          <View
            style={[styles.searchBar, { backgroundColor: theme.inputBg, borderColor: theme.border }]}
          >
            <Search size={16} color={theme.textMuted} />
            <TextInput
              placeholder="חיפוש לפי שם או אימייל..."
              placeholderTextColor={theme.textMuted}
              value={userSearch}
              onChangeText={setUserSearch}
              style={[styles.searchInput, { color: theme.text }]}
            />
          </View>

          {loadingUsers ? <ActivityIndicator color={theme.primary} /> : null}

          {candidates.slice(0, 20).map((candidate: any) => {
            const partnerName =
              `${candidate.first_name ?? ""} ${candidate.last_name ?? ""}`.trim() || candidate.email;
            const alreadyPartner = partners.some(
              (entry) => entry.partner_user_id === candidate.id && entry.active,
            );
            return (
              <Pressable
                key={candidate.id}
                disabled={alreadyPartner || createCampaign.isPending}
                onPress={() =>
                  createCampaign.mutate(
                    { userId: candidate.id },
                    {
                      onSuccess: (created) => {
                        setIsCreating(false);
                        setIssued({ code: created.code, partnerName });
                      },
                    },
                  )
                }
                style={[
                  styles.row,
                  {
                    backgroundColor: theme.card,
                    borderColor: theme.cardBorder,
                    opacity: alreadyPartner ? 0.45 : 1,
                  },
                ]}
              >
                <View style={styles.rowMain}>
                  <Text style={[styles.rowName, { color: theme.text }]} numberOfLines={1}>
                    {partnerName}
                  </Text>
                  <Text style={[styles.rowMeta, { color: theme.textMuted }]} numberOfLines={1}>
                    {candidate.email}
                  </Text>
                </View>
                {alreadyPartner ? (
                  <Text style={[styles.badge, { color: theme.textMuted }]}>כבר שותף</Text>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      </Modal>

      <Modal
        visible={issued !== null}
        onClose={() => setIssued(null)}
        title="הקישור מוכן"
        subtitle={issued ? `שלח אותו ל${issued.partnerName}` : undefined}
      >
        {issued ? <IssuedLink code={issued.code} /> : null}
      </Modal>
    </View>
  );
}

function PartnerCard({
  partner,
  onOpen,
}: {
  partner: ReferralCampaignOverview;
  onOpen: () => void;
}) {
  const { theme } = useAppTheme();
  const link = referralUrl(APP_BASE_URL, partner.code);

  return (
    <Pressable
      onPress={onOpen}
      style={[
        styles.card,
        { backgroundColor: theme.card, borderColor: theme.cardBorder, marginTop: 10 },
      ]}
    >
      <View style={styles.cardHead}>
        <View style={styles.partnerTitleGroup}>
          <Text style={[styles.cardTitle, { color: theme.text }]}>{partner.partner_name}</Text>
          {!partner.active ? (
            <Text style={[styles.inactiveTag, { color: theme.textMuted }]}>לא פעיל</Text>
          ) : null}
        </View>
        <ChevronLeft size={18} color={theme.textMuted} />
      </View>

      {partner.partner_email ? (
        <Text style={[styles.rowMeta, { color: theme.textMuted }]} numberOfLines={1}>
          {partner.partner_email}
        </Text>
      ) : null}

      <Pressable
        onPress={async () => {
          // A clipboard write can fail; say so instead of doing nothing.
          try {
            await Clipboard.setStringAsync(link);
            notify.success("הקישור הועתק");
          } catch {
            notify.error("ההעתקה נכשלה. אפשר לסמן ולהעתיק ידנית.");
          }
        }}
        style={styles.linkRow}
      >
        <Text style={[styles.link, { color: theme.textMuted }]} numberOfLines={1}>
          {link}
        </Text>
        <Copy size={14} color={theme.textMuted} />
      </Pressable>

      <View style={styles.summaryRow}>
        <Summary label="הצטרפו" value={partner.joined} theme={theme} />
        <Summary label="הופעלו" value={partner.activated} theme={theme} />
        <Summary label="נשארו" value={partner.retained} theme={theme} />
        {partner.in_review ? (
          <Summary label="לבדיקה" value={partner.in_review} theme={theme} tint="#f59e0b" />
        ) : null}
        {partner.rejected ? (
          <Summary label="נפסלו" value={partner.rejected} theme={theme} tint={theme.danger} />
        ) : null}
      </View>

      {(partner.indirect_joined > 0 || partner.indirect_activated > 0 || partner.indirect_retained > 0) ? (
        <View style={styles.summaryRow}>
          <Summary label="עקיף: הצטרפו" value={partner.indirect_joined} theme={theme} tint="#8b5cf6" />
          <Summary label="עקיף: הופעלו" value={partner.indirect_activated} theme={theme} tint="#8b5cf6" />
          <Summary label="עקיף: נשארו" value={partner.indirect_retained} theme={theme} tint="#8b5cf6" />
        </View>
      ) : null}
    </Pressable>
  );
}

function IssuedLink({ code }: { code: string }) {
  const { theme } = useAppTheme();
  const link = referralUrl(APP_BASE_URL, code);
  return (
    <View style={{ gap: 8 }}>
      <Text style={[styles.code, { color: theme.text }]}>{code}</Text>
      <Text style={[styles.link, { color: theme.textMuted, textAlign: "center" }]}>{link}</Text>
      <Button
        title="שיתוף"
        icon={<Share2 size={18} color="#ffffff" />}
        onPress={() =>
          Share.share({ message: referralShareMessage(APP_BASE_URL, code) }).catch(() => {})
        }
      />
      <Button
        title="העתקה"
        variant="outline"
        onPress={async () => {
          // A clipboard write can fail; say so instead of doing nothing.
          try {
            await Clipboard.setStringAsync(link);
            notify.success("הקישור הועתק");
          } catch {
            notify.error("ההעתקה נכשלה. אפשר לסמן ולהעתיק ידנית.");
          }
        }}
      />
    </View>
  );
}

/* ---------------------------------------------------------------- detail */

function PartnerDetail({ campaignId, onBack }: { campaignId: number; onBack: () => void }) {
  const { theme } = useAppTheme();

  const { data: partners = [] } = useReferralCampaignOverview();
  const partner = partners.find((entry) => entry.id === campaignId);

  const { data: rows = [], isLoading: loadingRows } = useReferralRows(campaignId);
  const { data: rewards = [] } = useReferralRewards(campaignId);

  const refresh = useRefreshReferralProgress();
  const setFraud = useSetReferralFraudStatus();
  const markPaid = useMarkRewardPaid();
  const setActive = useSetCampaignActive();

  const [filter, setFilter] = useState<FilterKey>("all");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<ReferralRow | null>(null);
  const [payingRewardId, setPayingRewardId] = useState<number | null>(null);
  const [payNote, setPayNote] = useState("");

  const summary = useMemo(() => summarizeReferrals(rows), [rows]);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return rows.filter((row) => {
      const matchesFilter =
        filter === "all" ||
        (filter === "review" || filter === "rejected"
          ? row.fraud_status === filter
          : row.status === filter && row.fraud_status !== "rejected");
      if (!matchesFilter) return false;
      if (!needle) return true;
      return (
        row.referred_email?.toLowerCase().includes(needle) ||
        row.referred_name?.toLowerCase().includes(needle) ||
        row.referrer_name?.toLowerCase().includes(needle)
      );
    });
  }, [rows, filter, search]);

  return (
    <View style={styles.tabContent}>
      <FlashList
        data={visible}
        keyExtractor={(row) => String(row.id)}
        contentContainerStyle={{ paddingBottom: 24 }}
        ListHeaderComponent={
          <View style={{ gap: 12 }}>
            <Pressable onPress={onBack} style={styles.backRow}>
              <Text style={[styles.backText, { color: theme.primary }]}>‹ כל השותפים</Text>
            </Pressable>

            <View
              style={[styles.card, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}
            >
              <View style={styles.cardHead}>
                <Text style={[styles.cardTitle, { color: theme.text }]}>
                  {partner?.partner_name}
                </Text>
                <Pressable
                  onPress={() => refresh.mutate({ campaignId })}
                  disabled={refresh.isPending}
                  style={styles.refreshBtn}
                >
                  <RefreshCw size={16} color={theme.textMuted} />
                </Pressable>
              </View>

              {partner ? <IssuedLink code={partner.code} /> : null}

              <View style={styles.summaryRow}>
                <Summary label="הצטרפו" value={summary.joined} theme={theme} />
                <Summary label="הופעלו" value={summary.activated} theme={theme} />
                <Summary label="נשארו" value={summary.retained} theme={theme} />
                <Summary label="לבדיקה" value={summary.review} theme={theme} tint="#f59e0b" />
                <Summary label="נפסלו" value={summary.rejected} theme={theme} tint={theme.danger} />
              </View>

              <View style={styles.activeRow}>
                <Text style={[styles.activeLabel, { color: theme.textMuted }]}>
                  קישור פעיל — כיבוי עוצר שיוך של אנשים חדשים, ולא מוחק את מי שכבר נספר
                </Text>
                <AppSwitch
                  value={Boolean(partner?.active)}
                  onValueChange={(value) => setActive.mutate({ id: campaignId, active: value })}
                />
              </View>
            </View>

            {rewards.map((reward) => {
              const current = reward.metric === "activated" ? summary.activated : summary.retained;
              const ratio = Math.min(1, current / reward.threshold);
              return (
                <View
                  key={reward.id}
                  style={[
                    styles.card,
                    { backgroundColor: theme.card, borderColor: theme.cardBorder },
                  ]}
                >
                  <Text style={[styles.rewardTitle, { color: theme.text }]}>{reward.label}</Text>
                  <Text style={[styles.rewardMeta, { color: theme.textMuted }]}>
                    {reward.reward_type === "cash" ? "מזומן" : "Dream Card"} · ₪ {reward.reward_value}
                  </Text>

                  <View style={[styles.progressTrack, { backgroundColor: theme.surfaceAlt }]}>
                    <View
                      style={[
                        styles.progressFill,
                        {
                          width: `${ratio * 100}%`,
                          backgroundColor: reward.earned_at ? "#10b981" : theme.primary,
                        },
                      ]}
                    />
                  </View>
                  <Text style={[styles.rewardMeta, { color: theme.textMuted }]}>
                    {current}/{reward.threshold}
                    {reward.paid_at
                      ? ` · נמסר${reward.paid_note ? ` (${reward.paid_note})` : ""}`
                      : reward.earned_at
                        ? " · הושג, ממתין למסירה"
                        : ""}
                  </Text>

                  {reward.earned_at && !reward.paid_at ? (
                    <Button
                      title="סמן כנמסר"
                      size="sm"
                      variant="outline"
                      onPress={() => {
                        setPayNote("");
                        setPayingRewardId(reward.id);
                      }}
                      style={{ marginTop: 8 }}
                    />
                  ) : null}
                </View>
              );
            })}

            <View style={styles.chipRow}>
              {FILTERS.map((option) => (
                <Pressable
                  key={option.key}
                  onPress={() => setFilter(option.key)}
                  style={[
                    styles.chip,
                    { backgroundColor: filter === option.key ? theme.primary : theme.surfaceAlt },
                  ]}
                >
                  <Text
                    style={[
                      styles.chipText,
                      { color: filter === option.key ? "#fff" : theme.textMuted },
                    ]}
                  >
                    {option.label}
                  </Text>
                </Pressable>
              ))}
            </View>

            <View
              style={[styles.searchBar, { backgroundColor: theme.inputBg, borderColor: theme.border }]}
            >
              <Search size={16} color={theme.textMuted} />
              <TextInput
                placeholder="חיפוש לפי שם או אימייל..."
                placeholderTextColor={theme.textMuted}
                value={search}
                onChangeText={setSearch}
                style={[styles.searchInput, { color: theme.text }]}
              />
            </View>

            {loadingRows ? <ActivityIndicator color={theme.primary} /> : null}
          </View>
        }
        ListEmptyComponent={
          loadingRows ? null : (
            <Text style={[styles.muted, { color: theme.textMuted, marginTop: 24 }]}>
              אין משתמשים שתואמים את הסינון.
            </Text>
          )
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => setSelected(item)}
            style={[styles.row, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}
          >
            <View style={styles.rowMain}>
              <Text style={[styles.rowName, { color: theme.text }]} numberOfLines={1}>
                {item.referred_name || item.referred_email}
              </Text>
              <Text style={[styles.rowMeta, { color: theme.textMuted }]} numberOfLines={1}>
                {item.referrer_name ? `הופנה ע"י ${item.referrer_name}` : "הגיע ישירות"} · עומק{" "}
                {item.depth} · {item.coupon_count} קופונים · {item.active_days_first_30}/3 ימים
              </Text>
            </View>

            <View style={styles.rowBadges}>
              <Text style={[styles.badge, { color: STATUS_BADGE[item.status]?.color }]}>
                {STATUS_BADGE[item.status]?.label}
              </Text>
              {item.fraud_status !== "normal" ? (
                <Text
                  style={[
                    styles.badge,
                    { color: item.fraud_status === "rejected" ? theme.danger : "#f59e0b" },
                  ]}
                >
                  {item.fraud_status === "rejected" ? "נפסל" : "לבדיקה"}
                </Text>
              ) : null}
            </View>
          </Pressable>
        )}
      />

      <Modal
        visible={selected !== null}
        onClose={() => setSelected(null)}
        title={selected?.referred_name || selected?.referred_email}
        subtitle={selected?.referred_email}
      >
        {selected ? (
          <View style={{ gap: 10 }}>
            <Detail label="קוד הפניה" value={selected.referral_code} theme={theme} />
            <Detail
              label={'הופנה ע"י'}
              value={selected.referrer_name || "ישירות מהשותף"}
              theme={theme}
            />
            <Detail label="עומק בשרשרת" value={String(selected.depth)} theme={theme} />
            <Detail label="נרשם" value={formatDate(selected.registered_at)} theme={theme} />
            <Detail label="קופון ראשון" value={formatDate(selected.first_coupon_at)} theme={theme} />
            <Detail label="קופונים בחשבון" value={String(selected.coupon_count)} theme={theme} />
            <Detail
              label="ימי פעילות (30 ימים ראשונים)"
              value={`${selected.active_days_first_30} מתוך 3 הנדרשים`}
              theme={theme}
            />
            <Detail
              label="ימי פעילות (ימים 31-60)"
              value={`${selected.active_days_31_60} מתוך 2 הנדרשים`}
              theme={theme}
            />
            <Detail label="הופעל" value={formatDate(selected.activated_at)} theme={theme} />
            <Detail label="נשאר" value={formatDate(selected.retained_at)} theme={theme} />

            {selected.fraud_reasons?.length ? (
              <Detail
                label="דגלים"
                value={selected.fraud_reasons.map((r) => FRAUD_LABELS[r] ?? r).join(", ")}
                theme={theme}
              />
            ) : null}
            {selected.review_note ? (
              <Detail label="הערת בדיקה" value={selected.review_note} theme={theme} />
            ) : null}

            <View style={styles.actionRow}>
              <Button
                title="תקין"
                size="sm"
                variant="outline"
                onPress={() => {
                  setFraud.mutate({ id: selected.id, status: "normal" });
                  setSelected(null);
                }}
              />
              <Button
                title="לבדיקה"
                size="sm"
                variant="warning"
                onPress={() => {
                  setFraud.mutate({ id: selected.id, status: "review" });
                  setSelected(null);
                }}
              />
              <Button
                title="פסול"
                size="sm"
                variant="danger"
                onPress={() => {
                  setFraud.mutate({ id: selected.id, status: "rejected" });
                  setSelected(null);
                }}
              />
            </View>
          </View>
        ) : null}
      </Modal>

      <Modal
        visible={payingRewardId !== null}
        onClose={() => setPayingRewardId(null)}
        title="סימון הטבה כנמסרה"
        subtitle="הסימון מתעד בלבד — את ההטבה עצמה מעבירים ידנית"
      >
        <TextInput
          placeholder="מספר Dream Card / אסמכתא"
          placeholderTextColor={theme.textMuted}
          value={payNote}
          onChangeText={setPayNote}
          style={[
            styles.noteInput,
            { backgroundColor: theme.inputBg, borderColor: theme.border, color: theme.text },
          ]}
        />
        <Button
          title="סמן כנמסר"
          onPress={() => {
            if (payingRewardId !== null) {
              markPaid.mutate({ id: payingRewardId, note: payNote.trim() || null });
            }
            setPayingRewardId(null);
          }}
          style={{ marginTop: 12 }}
        />
      </Modal>
    </View>
  );
}

/* ----------------------------------------------------------------- parts */

function Summary({
  label,
  value,
  theme,
  tint,
}: {
  label: string;
  value: number;
  theme: any;
  tint?: string;
}) {
  return (
    <View style={styles.summaryItem}>
      <Text style={[styles.summaryValue, { color: tint ?? theme.text }]}>{value}</Text>
      <Text style={[styles.summaryLabel, { color: theme.textMuted }]}>{label}</Text>
    </View>
  );
}

function Detail({ label, value, theme }: { label: string; value: string; theme: any }) {
  return (
    <View style={styles.detailRow}>
      <Text style={[styles.detailLabel, { color: theme.textMuted }]}>{label}</Text>
      <Text style={[styles.detailValue, { color: theme.text }]}>{value}</Text>
    </View>
  );
}

function formatDate(value: string | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("he-IL", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
  });
}

const styles = StyleSheet.create({
  tabContent: { flex: 1, gap: 0 },
  tabSwitcher: {
    flexDirection: rowStart,
    borderBottomWidth: StyleSheet.hairlineWidth,
    marginBottom: 8,
  },
  tabBtn: { flex: 1, paddingVertical: 10, alignItems: "center", borderRadius: 0 },
  tabBtnText: { fontFamily: fonts.bodyBold, fontSize: 14 },
  muted: { fontFamily: fonts.body, fontSize: 14, textAlign: "center" },

  card: { borderRadius: radii.card, borderWidth: StyleSheet.hairlineWidth, padding: 16, gap: 6 },
  cardHead: { flexDirection: rowStart, alignItems: "center", justifyContent: "space-between" },
  cardTitle: { fontFamily: fonts.displaySemi, fontSize: 16 },
  partnerTitleGroup: { flexDirection: rowStart, alignItems: "center", gap: 8 },
  inactiveTag: { fontFamily: fonts.body, fontSize: 11 },
  refreshBtn: { padding: 6 },
  refreshRow: { flexDirection: rowStart, alignItems: "center", justifyContent: "center", gap: 6 },
  refreshText: { fontFamily: fonts.body, fontSize: 12 },
  backRow: { paddingVertical: 4 },
  backText: { fontFamily: fonts.bodyBold, fontSize: 13, textAlign: "right" },

  linkRow: { flexDirection: rowStart, alignItems: "center", gap: 6 },
  link: { fontFamily: fonts.body, fontSize: 12, flexShrink: 1 },
  code: { fontFamily: fonts.display, fontSize: 32, letterSpacing: 4, textAlign: "center" },

  summaryRow: { flexDirection: rowStart, justifyContent: "space-between", marginTop: 8 },
  summaryItem: { flex: 1, alignItems: "center", gap: 2 },
  summaryValue: { fontFamily: fonts.display, fontSize: 20 },
  summaryLabel: { fontFamily: fonts.body, fontSize: 11, textAlign: "center" },

  activeRow: { flexDirection: rowStart, alignItems: "center", gap: 10, marginTop: 8 },
  activeLabel: { fontFamily: fonts.body, fontSize: 11, flex: 1, textAlign: "right", lineHeight: 16 },

  rewardTitle: { fontFamily: fonts.bodyBold, fontSize: 15, textAlign: "right" },
  rewardMeta: { fontFamily: fonts.body, fontSize: 12, textAlign: "right" },
  progressTrack: { height: 8, borderRadius: radii.pill, overflow: "hidden", marginVertical: 6 },
  progressFill: { height: "100%", borderRadius: radii.pill },

  chipRow: { flexDirection: rowStart, flexWrap: "wrap", gap: 6 },
  chip: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: radii.pill },
  chipText: { fontFamily: fonts.body, fontSize: 12 },

  searchBar: {
    flexDirection: rowStart,
    alignItems: "center",
    gap: 8,
    borderRadius: radii.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  searchInput: { flex: 1, fontFamily: fonts.body, fontSize: 14, textAlign: "right" },

  row: {
    flexDirection: rowStart,
    alignItems: "center",
    gap: 10,
    borderRadius: radii.md,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    marginTop: 8,
  },
  rowMain: { flex: 1, gap: 2 },
  rowName: { fontFamily: fonts.bodyBold, fontSize: 14, textAlign: "right" },
  rowMeta: { fontFamily: fonts.body, fontSize: 11, textAlign: "right" },
  rowBadges: { alignItems: "flex-end", gap: 2 },
  badge: { fontFamily: fonts.bodyBold, fontSize: 11 },

  detailRow: { flexDirection: rowStart, justifyContent: "space-between", gap: 12 },
  detailLabel: { fontFamily: fonts.body, fontSize: 12 },
  detailValue: { fontFamily: fonts.bodyBold, fontSize: 13, textAlign: "left", flexShrink: 1 },

  actionRow: { flexDirection: rowStart, gap: 8, marginTop: 12 },
  noteInput: {
    borderRadius: radii.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: fonts.body,
    textAlign: "right",
  },
});
