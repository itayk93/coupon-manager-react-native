import { couponRemainingValue, remainingAfterUsage } from "@/lib/couponTotals";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { View, StyleSheet, Pressable, Image, ActivityIndicator, Linking } from 'react-native';
import { FlashList } from "@shopify/flash-list";
import { CheckCheck, Check, ChevronDown, MapPin, ImagePlus, Sparkles, Trash2, AlertTriangle, ChevronLeft, Map, MessageSquareText } from "lucide-react-native";
import * as Haptics from "expo-haptics";
import * as Location from "expo-location";
import { Modal } from "@/components/ui/Modal";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { DecryptedCoupon } from "@/hooks/useCoupons";
import { useRecordUsage, useCouponUsageHistory } from "@/hooks/useCouponUsage";
import { findExistingUsageMatch } from "@/lib/usageDuplicateMatch";
import { createUsageIntentKeyHolder } from "@/lib/usageImportKey";
import { formatDateHebrew, formatIsraelDateTime, parseIsraelDateTime } from "@/lib/formatDate";
import { mapsSearchUrl } from "@/lib/mapsUrl";
import { getCompanyLogoSource } from "@/lib/companyLogos";
import { useAppTheme } from "@/contexts/ThemeContext";
import { CouponLocationMap } from "@/components/maps/CouponLocationMap";
import { PlacePickerModal } from "@/components/dashboard/PlacePickerModal";
import { supabase } from "@/integrations/supabase/client";
import { ParsedUsage, useParseUsageScreenshot, verifyCouponCodeInScreenshot } from "@/hooks/useUsageAI";
import { recordedUsageIsland } from "@/lib/islandCopy";
import { pushIsland } from "@/components/ui/Island";
import { formatIls } from "@/lib/formatIls";
import { matchCouponCode } from "@/lib/couponCodeMatch";
import { cacheParsedUsage, getCachedParsedUsage } from "@/lib/usageParseCache";
import { useRouter } from "expo-router";
import { notify } from "@/lib/notify";
import { AppText as Text } from '@/components/AppText';

type QuickUsageModalProps = {
  visible: boolean;
  onClose: () => void;
  coupons: DecryptedCoupon[];
  preselectedCoupon?: DecryptedCoupon | null;
  /**
   * A screenshot handed over from outside the app (the system share sheet).
   * Detection runs on it as soon as the modal opens, so the user lands straight
   * on the results instead of picking the image again.
   */
  initialScreenshotBase64?: string | null;
  importId?: string | null;
  onImportCompleted?: () => void;
  onImportPaused?: () => void;
  /** How much this usage took off the balance, so a caller can tell a partial
   *  usage from one that finishes the coupon. */
  onUsageSaved?: (usedAmount: number) => void;
};

export function QuickUsageModal({
  visible,
  onClose,
  coupons,
  preselectedCoupon,
  initialScreenshotBase64,
  importId,
  onImportCompleted,
  onImportPaused,
  onUsageSaved,
}: QuickUsageModalProps) {
  const router = useRouter();
  const { theme } = useAppTheme();
  const recordUsage = useRecordUsage();
  const parseUsage = useParseUsageScreenshot();

  const activeCoupons = coupons.filter((c) => c.status !== "נוצל");

  // The form is the screen. The AI readers are shortcuts that fill it in, so
  // the SMS box is an inline panel the helper button toggles open.
  const [isSmsOpen, setIsSmsOpen] = useState(false);
  const [smsText, setSmsText] = useState("");
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);

  const [selectedCouponId, setSelectedCouponId] = useState<number | null>(
    preselectedCoupon ? preselectedCoupon.id : null
  );
  const [amount, setAmount] = useState("");
  const [details, setDetails] = useState("");
  const [placeName, setPlaceName] = useState("");
  const [placeAddress, setPlaceAddress] = useState("");
  const [location, setLocation] = useState<{ latitude: number; longitude: number } | null>(null);
  const [isSearchingPlace, setIsSearchingPlace] = useState(false);
  const [placeSearchMessage, setPlaceSearchMessage] = useState("");
  const [isLocating, setIsLocating] = useState(false);
  const [isPlacePickerOpen, setIsPlacePickerOpen] = useState(false);
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [error, setError] = useState("");
  const [amountError, setAmountError] = useState("");
  const [aiError, setAiError] = useState("");
  const [isConfirmingFullUse, setIsConfirmingFullUse] = useState(false);
  const [detectedUsages, setDetectedUsages] = useState<ParsedUsage[]>([]);
  // What the person is typing into a usage's time field, while it is still
  // half-written. `usedAt` keeps the ISO instant and is only updated once the
  // draft is a complete, real date — otherwise deleting a digit would rewrite
  // the record to something the person did not mean.
  const [usedAtDrafts, setUsedAtDrafts] = useState<Record<string, string>>({});
  const [savingDetected, setSavingDetected] = useState(false);
  const [detectedCouponCode, setDetectedCouponCode] = useState<string | null>(null);
  const [detectionWarnings, setDetectionWarnings] = useState<string[]>([]);
  const [matchState, setMatchState] = useState<"idle" | "matched" | "not-found" | "ambiguous">("idle");
  const resolvedPlaceQuery = useRef("");
  // One idempotency key per submit intent: a retried or double-tapped submit
  // reuses it, success or closing the modal mints the next one.
  const usageKeyHolder = useRef(createUsageIntentKeyHolder());
  // Which batch the current intent key belongs to. A retry of the same batch keeps
  // the key so the server sees a replay; a changed batch must get a fresh one, or the
  // server would treat the edited amounts as the batch it already recorded.
  const batchSignatureRef = useRef<string | null>(null);
  // Synchronous guard so a rapid double-tap cannot fire a second mutateAsync
  // before recordUsage.isPending has re-rendered the buttons as disabled.
  const submitInFlight = useRef(false);

  useEffect(() => {
    if (!visible) {
      usageKeyHolder.current.reset();
      batchSignatureRef.current = null;
    }
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    setIsSmsOpen(false);
    setSmsText("");
    setIsDetailsOpen(false);
    setSelectedCouponId(
      preselectedCoupon ? preselectedCoupon.id : null
    );
    setAmount("");
    setDetails("");
    setPlaceName("");
    resolvedPlaceQuery.current = "";
    setPlaceAddress("");
    setLocation(null);
    setIsSearchingPlace(false);
    setPlaceSearchMessage("");
    setIsPlacePickerOpen(false);
    setError("");
    setAmountError("");
    setAiError("");
    setIsPickerOpen(false);
    setIsConfirmingFullUse(false);
    setDetectedUsages([]);
    setUsedAtDrafts({});
    setDetectedCouponCode(null);
    setDetectionWarnings([]);
    setMatchState("idle");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, preselectedCoupon?.id]);

  useEffect(() => {
    const query = placeName.trim();
    if (!visible || query.length < 3) {
      setPlaceSearchMessage("");
      return;
    }
    if (resolvedPlaceQuery.current === query) return;

    let cancelled = false;
    const timer = setTimeout(async () => {
      setIsSearchingPlace(true);
      setPlaceSearchMessage("");
      const { data, error } = await supabase.functions.invoke("geocode-address", {
        body: { query },
      });
      if (cancelled) return;
      setIsSearchingPlace(false);
      if (error || !data?.result) {
        const diagnostics = Array.isArray(data?.diagnostics) ? data.diagnostics.join(", ") : "אין תשובת Google";
        setPlaceSearchMessage(`Google לא מצא את המקום (${diagnostics})`);
        return;
      }
      const result = data.result as {
        placeName: string;
        address: string;
        latitude: number | null;
        longitude: number | null;
      };
      resolvedPlaceQuery.current = result.placeName || query;
      if (result.placeName && result.placeName !== query) setPlaceName(result.placeName);
      setPlaceAddress(result.address || "");
      if (result.latitude !== null && result.longitude !== null) {
        setLocation({ latitude: result.latitude, longitude: result.longitude });
        setPlaceSearchMessage("המקום נמצא והמפה עודכנה");
      } else {
        setLocation(null);
        const diagnostics = Array.isArray(data?.diagnostics) ? ` (${data.diagnostics.join(", ")})` : "";
        setPlaceSearchMessage(`הכתובת נמצאה, אבל Google לא החזיר קואורדינטות${diagnostics}`);
      }
    }, 650);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [placeName, visible]);

  const useCurrentLocation = async () => {
    setIsLocating(true);
    setPlaceSearchMessage("");
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== "granted") {
        setPlaceSearchMessage("צריך לאפשר גישה למיקום כדי לרשום את המקום הנוכחי.");
        return;
      }
      const current = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const nextLocation = { latitude: current.coords.latitude, longitude: current.coords.longitude };
      setLocation(nextLocation);
      const [address] = await Location.reverseGeocodeAsync(nextLocation);
      const formattedAddress = [address?.street, address?.streetNumber, address?.city].filter(Boolean).join(", ");
      if (formattedAddress) setPlaceAddress(formattedAddress);
      setPlaceName("המקום שבו אני נמצא");
      setPlaceSearchMessage("המיקום הנוכחי נרשם");
    } catch {
      setPlaceSearchMessage("לא הצלחתי לקרוא את המיקום. אפשר לבחור נקודה במפה.");
    } finally {
      setIsLocating(false);
    }
  };

  const selectedCoupon = coupons.find((c) => c.id === selectedCouponId);
  const isOneTimeCoupon = selectedCoupon?.is_one_time === true;
  const remaining = selectedCoupon
    ? Math.max(0, couponRemainingValue(selectedCoupon))
    : 0;

  // Existing ledger for the chosen coupon, so a detected usage that the server
  // would silently skip is flagged here instead — before the user hits confirm.
  const { data: usageHistory = [] } = useCouponUsageHistory(
    detectedUsages.length ? selectedCoupon ?? null : null
  );
  const duplicateMatches = useMemo(() => {
    const rows = usageHistory.filter((row) => row.source_table !== "sum_row");
    const map: Record<string, (typeof rows)[number]> = {};
    for (const usage of detectedUsages) {
      const hit = findExistingUsageMatch(
        { amount: usage.amount, usedAt: usage.usedAt },
        rows
      );
      if (hit) map[usage.id] = hit;
    }
    return map;
  }, [detectedUsages, usageHistory]);
  const duplicateCount = Object.keys(duplicateMatches).length;
  const [expandedDuplicateId, setExpandedDuplicateId] = useState<string | null>(null);

  const submitUsage = async (numAmount: number, usageDetails: string) => {
    if (submitInFlight.current) return;
    submitInFlight.current = true;
    try {
      await recordUsage.mutateAsync({
        couponId: selectedCouponId as number,
        usedAmount: numAmount,
        details: usageDetails,
        placeName,
        placeAddress,
        latitude: location?.latitude,
        longitude: location?.longitude,
        importKey: usageKeyHolder.current.get(),
      });
      usageKeyHolder.current.reset();
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setAmount("");
      setDetails("");
      setPlaceName("");
      setPlaceAddress("");
      setLocation(null);
      setError("");
      setAmountError("");
      setAiError("");
      onUsageSaved?.(numAmount);
      onClose();
    } finally {
      submitInFlight.current = false;
    }
  };

  const handleConfirmFullUse = async () => {
    if (!selectedCouponId || remaining <= 0) return;
    try {
      await submitUsage(remaining, details.trim() || "סימון הקופון כנוצל");
      setIsConfirmingFullUse(false);
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      console.error(e);
    }
  };

  const handleSubmit = async () => {
    if (!selectedCouponId) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      setError("יש לבחור קופון לדיווח");
      setAmountError("");
      return;
    }
    if (isOneTimeCoupon) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      setError("קופון חד־פעמי ניתן לסמן רק כנוצל במלואו");
      setAmountError("");
      return;
    }
    const numAmount = Number(amount);
    if (!amount.trim() || isNaN(numAmount) || numAmount <= 0) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      setError("");
      setAmountError("יש להזין סכום שימוש חיובי");
      return;
    }
    if (numAmount > remaining) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      setError("");
      setAmountError(`הסכום שהוזן (${formatIls(numAmount)}) גבוה מהיתרה (${formatIls(remaining)})`);
      return;
    }

    try {
      await submitUsage(numAmount, details.trim() || "שימוש מהיר באפליקציה");
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      console.error(e);
    }
  };

  const pickUsageScreenshot = async () => {
    let ImagePicker: typeof import("expo-image-picker");
    try {
      ImagePicker = require("expo-image-picker");
    } catch {
      setError("זיהוי מתמונה אינו זמין בגרסה המותקנת");
      setAiError("");
      return;
    }
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setAiError("צריך לאפשר גישה לתמונות כדי להעלות צילום מסך");
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      base64: true,
      quality: 0.6,
    });
    if (result.canceled) return;
    const base64 = result.assets?.[0]?.base64;
    if (!base64) {
      setAiError("לא ניתן לקרוא את התמונה");
      return;
    }
    setError("");
    setAmountError("");
    setAiError("");
    try {
      await applyParsedResult(await parseUsage.mutateAsync({ imageBase64: base64 }), base64);
    } catch (e) {
      setAiError(e instanceof Error ? e.message : "לא הצלחנו לפענח את התמונה");
      console.error(e);
    }
  };

  const parseSmsText = async () => {
    const text = smsText.trim();
    if (text.length < 10) {
      setAiError("צריך להדביק את תוכן ההודעה כדי לנתח אותה");
      return;
    }
    setError("");
    setAmountError("");
    setAiError("");
    try {
      await applyParsedResult(await parseUsage.mutateAsync({ text }));
    } catch (e) {
      setAiError(e instanceof Error ? e.message : "לא הצלחנו לפענח את ההודעה");
      console.error(e);
    }
  };

  // Screenshots arriving from the share sheet skip the picker entirely.
  useEffect(() => {
    if (!visible || !initialScreenshotBase64) return;
    let cancelled = false;
    setError("");
    setAmountError("");
    setAiError("");
    // The same shared screenshot can pass through here twice: once on arrival,
    // and again after the user detoured to add the missing coupon. Reuse the
    // first parse — a re-run costs another AI call and can return a different
    // (worse) coupon code for the same image.
    const cached = importId ? getCachedParsedUsage(importId) : null;
    if (cached) {
      void applyParsedResult(cached, initialScreenshotBase64);
      return;
    }
    parseUsage
      .mutateAsync({ imageBase64: initialScreenshotBase64 })
      .then((parsed) => {
        if (importId) cacheParsedUsage(importId, parsed);
        if (!cancelled) void applyParsedResult(parsed, initialScreenshotBase64);
      })
      .catch((e) => {
        setAiError(e instanceof Error ? e.message : "לא הצלחנו לפענח את התמונה");
        console.error(e);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, initialScreenshotBase64]);

  const applyParsedResult = async (
    parsed: Awaited<ReturnType<typeof parseUsage.mutateAsync>>,
    sourceImageBase64?: string | null
  ) => {
    // Coupon screenshots can be mistaken for usage. A shared image without a
    // positive usage amount must not open a review with a fabricated zero row.
    if (importId && parsed.usages.every((usage) => usage.amount <= 0)) {
      notify.warning("לא זוהה שימוש בתמונה", "לא נרשם שימוש בקופון.");
      onImportCompleted?.();
      return;
    }
    setError("");
    setAmountError("");
    setAiError("");
    setDetectedUsages(parsed.usages);
    setUsedAtDrafts({});
    setDetectedCouponCode(parsed.couponCode);
    setDetectionWarnings(parsed.warnings);
    const match = matchCouponCode(parsed.couponCode, coupons);
    if (match.kind === "exact") {
      setSelectedCouponId(match.coupon.id);
      setMatchState("matched");
      return;
    }
    if (match.kind === "partial" && sourceImageBase64 && parsed.couponCodeConfidence >= 0.75) {
      const verified = await verifyCouponCodeInScreenshot(sourceImageBase64, match.coupon.code);
      if (verified) {
        setSelectedCouponId(match.coupon.id);
        setMatchState("matched");
        return;
      }
    }
    setSelectedCouponId(null);
    if (match.kind === "ambiguous" || match.kind === "partial") {
      setMatchState("ambiguous");
      setIsPickerOpen(true);
    } else {
      setMatchState("not-found");
    }
  };

  // The coupon list refreshes after the user comes back from adding the
  // missing coupon. Re-run the match then, so the "coupon not found" card
  // resolves itself instead of asking again for a coupon that now exists.
  useEffect(() => {
    if (!visible || selectedCouponId || !detectedCouponCode) return;
    if (matchState !== "not-found" && matchState !== "ambiguous") return;
    // Exact only: the add screen was pre-filled with the detected code, so the
    // new coupon matches exactly; partial matches keep needing the picker.
    const match = matchCouponCode(detectedCouponCode, coupons);
    if (match.kind === "exact") {
      setSelectedCouponId(match.coupon.id);
      setMatchState("matched");
      setIsPickerOpen(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coupons, visible, selectedCouponId, detectedCouponCode, matchState]);

  const updateDetectedUsage = (id: string, field: keyof ParsedUsage, value: string | number) => {
    setDetectedUsages((current) => current.map((item) => item.id === id ? { ...item, [field]: value } : item));
  };

  const saveDetectedUsages = async () => {
    if (!selectedCouponId) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      return setError("יש לבחור קופון");
    }
    const valid = detectedUsages.filter(
      (item) => item.amount > 0 && !duplicateMatches[item.id]
    );
    if (!valid.length) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      return setError(
        duplicateCount
          ? "כל השימושים שזוהו כבר קיימים בקופון לפי סכום ומועד."
          : "לא נשארו שימושים תקינים לאישור"
      );
    }
    setSavingDetected(true);
    setError("");
    setAmountError("");
    const signature = JSON.stringify([selectedCouponId, valid.map((item) => [item.amount, item.usedAt ?? null, item.placeName ?? "", item.placeAddress ?? ""])]);
    if (batchSignatureRef.current !== signature) {
      usageKeyHolder.current.reset();
      batchSignatureRef.current = signature;
    }
    try {
      // A key per submit intent: a lost response or a second tap reaches the server as
      // a replay instead of recording the whole batch twice.
      const result = await recordUsage.mutateBatchAsync({ couponId: selectedCouponId, usages: valid, importId: importId || usageKeyHolder.current.get() });
      if (result.insertedCount === 0) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
        setError("כל השימושים האלה כבר דווחו לפי סכום ומועד.");
        return;
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      usageKeyHolder.current.reset();
      batchSignatureRef.current = null;
      const savedCoupon = coupons.find((c) => c.id === selectedCouponId);
      setDetectedUsages([]);
      setUsedAtDrafts({});
      onImportCompleted?.();
      onClose();
      if (savedCoupon) {
        const added = result.insertedCount === valid.length
          ? valid.reduce((sum, item) => sum + item.amount, 0)
          : null;
        pushIsland(recordedUsageIsland({
          company: savedCoupon.company || "",
          count: result.insertedCount,
          amount: added,
          remaining: remainingAfterUsage(savedCoupon, result.newUsed, added),
          fullyUsed: result.fullyUsed,
        }));
      }
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      console.error(e);
    } finally {
      setSavingDetected(false);
    }
  };

  // Once the AI has produced rows (or failed to place the coupon), the modal
  // becomes a review screen and the entry form steps aside.
  const isReviewing =
    detectedUsages.length > 0 || matchState === "not-found" || matchState === "ambiguous";
  const isBusy = parseUsage.isPending;
  const showForm = !isBusy && !isReviewing;

  return (
    <Modal
      visible={visible}
      onClose={onClose}
      title="דיווח מהיר על שימוש"
      subtitle={isOneTimeCoupon ? "סמן את הקופון כנוצל במלואו" : "הורד סכום שנוצל מיתרת הקופון"}
    >
      <View style={styles.container}>
        {isBusy ? (
          <View style={[styles.processingCard, { backgroundColor: theme.primaryMuted, borderColor: theme.primary }]}>
            <ActivityIndicator size="large" color={theme.primary} />
            <Text style={[styles.processingTitle, { color: theme.text }]}>ה־AI קורא את צילום המסך</Text>
            <Text style={[styles.processingText, { color: theme.textMuted }]}>מזהים שימושים, סכומים ותאריכים…</Text>
          </View>
        ) : null}

        {/* Optional shortcuts that fill the form in for you. Compact on purpose
            — the form below is the actual screen, not a fallback. */}
        {showForm ? (
          <View style={styles.aiRow}>
            <Pressable
              onPress={pickUsageScreenshot}
              accessibilityRole="button"
              accessibilityLabel="מילוי אוטומטי מצילום מסך"
              style={[styles.aiChip, { backgroundColor: theme.primaryMuted, borderColor: theme.primary }]}
            >
              <ImagePlus size={17} color={theme.primary} />
              <Text style={[styles.aiChipText, { color: theme.primary }]}>מצילום מסך</Text>
            </Pressable>

            <Pressable
              onPress={() => {
                setAiError("");
                setIsSmsOpen((open) => !open);
              }}
              accessibilityRole="button"
              accessibilityState={{ expanded: isSmsOpen }}
              accessibilityLabel="מילוי אוטומטי מהודעת SMS"
              style={[styles.aiChip, { backgroundColor: theme.primaryMuted, borderColor: theme.primary }]}
            >
              <MessageSquareText size={17} color={theme.primary} />
              <Text style={[styles.aiChipText, { color: theme.primary }]}>מ-SMS</Text>
            </Pressable>
          </View>
        ) : null}

        {showForm && isSmsOpen ? (
          <View style={styles.smsSection}>
            <Input
              placeholder="הדביקו כאן את תוכן ההודעה"
              value={smsText}
              onChangeText={(value) => {
                setSmsText(value);
                setAiError("");
              }}
              multiline
              numberOfLines={5}
              style={styles.smsInput}
            />
            <Button
              title="ניתוח ההודעה"
              onPress={parseSmsText}
              size="md"
              icon={<Sparkles size={17} color="#ffffff" />}
            />
          </View>
        ) : null}

        {showForm && aiError ? (
          <Text style={[styles.batchError, { color: theme.danger }]}>{aiError}</Text>
        ) : null}

        {matchState === "not-found" ? (
          <Text style={[styles.matchWarning, { color: theme.warning }]}>
            הקופון לא נמצא. הקוד {detectedCouponCode || "לא זוהה"} לא קיים בקופונים שלך.
          </Text>
        ) : null}

        {matchState === "ambiguous" ? (
          <Text style={[styles.matchWarning, { color: theme.warning }]}>נמצאו כמה אפשרויות. צריך לבחור קופון.</Text>
        ) : null}
        {detectionWarnings.map((warning) => <Text key={warning} style={[styles.matchWarning, { color: theme.warning }]}>{warning}</Text>)}

        {/* Coupon Selector — the review screen and the form both need it */}
        {(isReviewing || showForm) && matchState !== "not-found" ? (
          <>
        <Text style={[styles.label, { color: theme.text }]}>בחר קופון</Text>
        <Pressable
          onPress={() => setIsPickerOpen(!isPickerOpen)}
          style={[
            styles.couponSelector,
            {
              backgroundColor: theme.inputBg,
              borderColor: theme.border,
            },
          ]}
        >
          <ChevronDown size={18} color={theme.textMuted} />
          {selectedCoupon ? (
            <View style={styles.selectedCouponRow}>
              <Image
                source={getCompanyLogoSource(selectedCoupon.company)}
                style={styles.logo}
                resizeMode="contain"
              />
              <View style={styles.selectedTextGroup}>
                <Text
                  numberOfLines={1}
                  style={[styles.couponName, { color: theme.text }]}
                >
                  {selectedCoupon.company}
                </Text>
                <Text style={[styles.couponBalance, { color: theme.primary }]}>
                  יתרה: {formatIls(remaining)}
                </Text>
              </View>
            </View>
          ) : (
            <Text style={[styles.placeholderText, { color: theme.textMuted }]}>
              לא נבחרו קופונים
            </Text>
          )}
        </Pressable>
        {error && !detectedUsages.length ? <Text style={[styles.batchError, { color: theme.danger }]}>{error}</Text> : null}
          </>
        ) : null}

        {detectedUsages.length ? (
          <View style={styles.detectedSection}>
            <View style={styles.detectedHeader}>
              <Text style={[styles.detectedCount, { color: theme.primary }]}>{detectedUsages.length} שימושים זוהו</Text>
              <Text style={[styles.detectedTitle, { color: theme.text }]}>בדיקה לפני אישור</Text>
            </View>
            {duplicateCount ? (
              <Text style={[styles.duplicateSummary, { color: theme.warning }]}>
                {duplicateCount} מתוכם כבר קיימים בקופון ולא יתווספו. לחיצה על שורה מסומנת פותחת את השימוש הקיים.
              </Text>
            ) : null}
            {detectedUsages.map((item, index) => {
              const duplicateOf = duplicateMatches[item.id];
              const isExpanded = expandedDuplicateId === item.id;
              return (
              <View key={item.id} style={[styles.usageCard, { borderColor: duplicateOf ? theme.warning : theme.border, backgroundColor: theme.surfaceAlt }]}>
                <View style={styles.usageCardHeader}>
                  <Pressable
                    accessibilityLabel={`מחיקת שימוש ${index + 1}`}
                    onPress={() => setDetectedUsages((all) => all.filter((row) => row.id !== item.id))}
                    style={styles.deleteUsage}
                  ><Trash2 size={18} color={theme.danger} /></Pressable>
                  <Text style={[styles.usageIndex, { color: theme.text }]}>שימוש {index + 1}</Text>
                </View>
                {duplicateOf ? (
                  <>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`שימוש ${index + 1} כבר קיים בקופון — הצגת הפרטים`}
                      onPress={() => setExpandedDuplicateId(isExpanded ? null : item.id)}
                      style={[styles.duplicateBadge, { borderColor: theme.warning, backgroundColor: theme.surface }]}
                    >
                      <ChevronDown size={16} color={theme.warning} style={{ transform: [{ rotate: isExpanded ? "180deg" : "0deg" }] }} />
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.duplicateBadgeTitle, { color: theme.warning }]}>שימוש זה כבר קיים בקופון</Text>
                        <Text style={[styles.duplicateBadgeReason, { color: theme.textMuted }]}>
                          אותו סכום ({formatIls(Math.abs(duplicateOf.transaction_amount))}) ואותו מועד (עד הדקה).
                        </Text>
                      </View>
                      <AlertTriangle size={16} color={theme.warning} />
                    </Pressable>
                    {isExpanded ? (
                      <View style={[styles.duplicateDetails, { borderColor: theme.border, backgroundColor: theme.surface }]}>
                        <Text style={[styles.duplicateDetailLine, { color: theme.text }]}>
                          {duplicateOf.place_name || duplicateOf.place_address || duplicateOf.details}
                        </Text>
                        <Text style={[styles.duplicateDetailLine, { color: theme.textMuted }]}>
                          {formatIls(Math.abs(duplicateOf.transaction_amount))}
                          {duplicateOf.timestamp ? ` · ${formatDateHebrew(duplicateOf.timestamp)}` : ""}
                        </Text>
                        {selectedCoupon ? (
                          <Pressable
                            accessibilityRole="button"
                            onPress={() => {
                              onImportPaused?.();
                              onClose();
                              router.push({
                                pathname: "/coupons/[id]",
                                params: { id: String(selectedCoupon.id), highlightUsage: String(duplicateOf.id) },
                              });
                            }}
                            style={styles.duplicateOpenLink}
                          >
                            <ChevronLeft size={16} color={theme.primary} />
                            <Text style={[styles.duplicateOpenLinkText, { color: theme.primary }]}>פתח את השימוש בקופון</Text>
                          </Pressable>
                        ) : null}
                      </View>
                    ) : null}
                  </>
                ) : null}
                <Input label="סכום (₪)" keyboardType="decimal-pad" value={String(item.amount)} onChangeText={(value) => updateDetectedUsage(item.id, "amount", Number(value) || 0)} />
                <Input label="מקום" value={item.placeName} onChangeText={(value) => updateDetectedUsage(item.id, "placeName", value)} />
                <Input label="כתובת" value={item.placeAddress} placeholder="לא נמצאה כתובת — אפשר לערוך" onChangeText={(value) => updateDetectedUsage(item.id, "placeAddress", value)} />
                <Input
                  label="מועד השימוש (שעון ישראל)"
                  value={usedAtDrafts[item.id] ?? formatIsraelDateTime(item.usedAt) ?? ""}
                  placeholder="dd/mm/yyyy hh:mm"
                  keyboardType="numbers-and-punctuation"
                  onChangeText={(value) => {
                    setUsedAtDrafts((current) => ({ ...current, [item.id]: value }));
                    const iso = parseIsraelDateTime(value);
                    if (iso) updateDetectedUsage(item.id, "usedAt", iso);
                  }}
                  error={
                    usedAtDrafts[item.id] && !parseIsraelDateTime(usedAtDrafts[item.id])
                      ? "תאריך לא תקין. הפורמט הוא dd/mm/yyyy hh:mm"
                      : undefined
                  }
                />
                {item.latitude !== null && item.longitude !== null && mapsSearchUrl(item.latitude, item.longitude) ? (
                  <Pressable
                    accessibilityRole="link"
                    accessibilityLabel={`פתיחת ${item.placeName || "המיקום"} במפה`}
                    onPress={() => {
                      const url = mapsSearchUrl(item.latitude as number, item.longitude as number);
                      if (url) void Linking.openURL(url);
                    }}
                    style={[styles.detectedMapButton, { borderColor: theme.border, backgroundColor: theme.surfaceAlt }]}
                  >
                    <Map size={15} color={theme.primary} />
                    <Text style={[styles.detectedMapButtonText, { color: theme.primary }]}>הצג את המיקום במפה</Text>
                  </Pressable>
                ) : null}
              </View>
              );
            })}
            {error ? <Text style={[styles.batchError, { color: theme.danger }]}>{error}</Text> : null}
            <Button
              title={
                duplicateCount
                  ? `הוספת ${detectedUsages.length - duplicateCount} שימושים (${duplicateCount} כבר קיימים)`
                  : `אישור והוספת ${detectedUsages.length} שימושים`
              }
              onPress={saveDetectedUsages}
              loading={savingDetected}
              disabled={savingDetected || matchState === "not-found" || detectedUsages.length === duplicateCount}
            />
          </View>
        ) : null}

        {/* Dropdown list if opened */}
        {isPickerOpen && matchState !== "not-found" ? (
          <View
            style={[
              styles.dropdown,
              {
                backgroundColor: theme.card,
                borderColor: theme.border,
              },
            ]}
          >
            <FlashList
              data={activeCoupons}
              keyExtractor={(c) => String(c.id)}
              style={{ maxHeight: 200 }}
              renderItem={({ item }) => {
                const rem = Math.max(0, couponRemainingValue(item));
                const isCurrent = item.id === selectedCouponId;
                return (
                  <Pressable
                    onPress={() => {
                      setSelectedCouponId(item.id);
                      setIsPickerOpen(false);
                      setMatchState("matched");
                      setIsConfirmingFullUse(false);
                      setError("");
                      setAiError("");
                    }}
                    style={[
                      styles.dropdownItem,
                      {
                        backgroundColor: isCurrent
                          ? theme.primaryMuted
                          : "transparent",
                      },
                    ]}
                  >
                    {isCurrent ? (
                      <Check size={16} color={theme.primary} />
                    ) : (
                      <View style={{ width: 16 }} />
                    )}
                    <View style={styles.itemInfo}>
                      <Text
                        numberOfLines={1}
                        style={[styles.itemName, { color: theme.text }]}
                      >
                        {item.company} ({item.code ? "•••" + item.code.slice(-4) : ""})
                      </Text>
                      <Text
                        style={[styles.itemSub, { color: theme.textMuted }]}
                      >
                        יתרה: {formatIls(rem)}
                      </Text>
                    </View>
                    <Image
                      source={getCompanyLogoSource(item.company)}
                      style={styles.itemLogo}
                      resizeMode="contain"
                    />
                  </Pressable>
                );
              }}
            />
          </View>
        ) : null}

        {showForm ? (
          <>
        {/* Amount Input */}
        <View style={styles.amountContainer}>
          {!isOneTimeCoupon ? (
            <Input
              label="סכום השימוש (₪) *"
              placeholder="0.00"
              keyboardType="decimal-pad"
              value={amount}
              onChangeText={(val) => {
                setAmount(val.replace(",", "."));
                setAmountError("");
              }}
              error={amountError}
            />
          ) : null}
          {remaining > 0 ? (
            isConfirmingFullUse ? (
              <View
                style={[
                  styles.confirmBox,
                  { backgroundColor: theme.primaryMuted, borderColor: theme.primary },
                ]}
              >
                <Text style={[styles.confirmText, { color: theme.text }]}>
                  לסמן את כל היתרה שנותרה ({formatIls(remaining)}) כנוצלה?
                  הקופון יעבור לסטטוס "נוצל".
                </Text>
                <View style={styles.confirmActions}>
                  <Button
                    title="ביטול"
                    onPress={() => setIsConfirmingFullUse(false)}
                    variant="ghost"
                    size="md"
                    disabled={recordUsage.isPending}
                    style={styles.confirmBtn}
                  />
                  <Button
                    title="כן, סמן כנוצל"
                    onPress={handleConfirmFullUse}
                    variant="primary"
                    size="md"
                    loading={recordUsage.isPending}
                    style={styles.confirmBtn}
                  />
                </View>
              </View>
            ) : (
              <Button
                title={`סימון הקופון כנוצל (${formatIls(remaining)})`}
                onPress={() => setIsConfirmingFullUse(true)}
                variant="outline"
                size="lg"
                disabled={recordUsage.isPending}
                icon={<CheckCheck size={20} color={theme.primary} />}
                style={styles.fullUseBtn}
              />
            )
          ) : null}
        </View>

        {!isOneTimeCoupon ? (
          <Button
            title="רשום שימוש ועדכן יתרה"
            onPress={handleSubmit}
            loading={recordUsage.isPending}
            style={{ marginTop: 4 }}
          />
        ) : null}

        {/* Everything below is optional — collapsed so the two required fields
            and the save button fit on screen without scrolling. */}
        <Pressable
          onPress={() => setIsDetailsOpen((open) => !open)}
          accessibilityRole="button"
          accessibilityState={{ expanded: isDetailsOpen }}
          accessibilityLabel="פרטים ומיקום, אופציונלי"
          style={[styles.accordionHeader, { borderColor: theme.border }]}
        >
          <Text style={[styles.accordionTitle, { color: theme.text }]}>
            פרטים ומיקום (אופציונלי)
          </Text>
          <ChevronDown
            size={18}
            color={theme.textMuted}
            style={{ transform: [{ rotate: isDetailsOpen ? "180deg" : "0deg" }] }}
          />
        </Pressable>

        {isDetailsOpen ? (
          <View style={styles.accordionBody}>
            <Input
              label="פרטים נוספים"
              placeholder="הערה על השימוש"
              value={details}
              onChangeText={setDetails}
            />

            <Input
              label="שם המקום"
              placeholder="למשל: בית קפה דיזנגוף תל אביב"
              value={placeName}
              onChangeText={(value) => {
                setPlaceName(value);
                resolvedPlaceQuery.current = "";
                setPlaceSearchMessage("");
              }}
            />
            {isSearchingPlace || placeSearchMessage ? (
              <Text style={[styles.placeSearchMessage, { color: theme.textMuted }]}>
                {isSearchingPlace ? "מחפש את המקום..." : placeSearchMessage}
              </Text>
            ) : null}

            <View style={styles.placeActions}>
              <Button
                title={isLocating ? "מאתר..." : "המיקום שלי"}
                onPress={useCurrentLocation}
                variant="outline"
                size="md"
                icon={<MapPin size={16} color={theme.primary} />}
                disabled={isLocating}
                style={styles.placeActionBtn}
              />
              <Button
                title="מקום שהייתי בו"
                onPress={() => setIsPlacePickerOpen(true)}
                variant="outline"
                size="md"
                icon={<MapPin size={16} color={theme.primary} />}
                style={styles.placeActionBtn}
              />
            </View>

            <Input
              label="כתובת המקום"
              placeholder="רחוב, מספר, עיר"
              value={placeAddress}
              onChangeText={setPlaceAddress}
            />

            {/* The map only earns its 180px once there is a pin to show. */}
            {location ? (
              <>
                <CouponLocationMap
                  location={location}
                  editable
                  onLocationChange={setLocation}
                  height={180}
                />
                <Text style={[styles.coordinates, { color: theme.textMuted }]}>
                  {location.latitude.toFixed(6)}, {location.longitude.toFixed(6)}
                </Text>
              </>
            ) : null}
          </View>
        ) : null}

          </>
        ) : null}
      </View>

      <PlacePickerModal
        visible={isPlacePickerOpen}
        onClose={() => setIsPlacePickerOpen(false)}
        onPick={({ placeName: name, placeAddress: address, latitude, longitude }) => {
          setPlaceName(name);
          setPlaceAddress(address);
          setLocation({ latitude, longitude });
          resolvedPlaceQuery.current = name;
          setPlaceSearchMessage("המקום נבחר מההיסטוריה");
        }}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingVertical: 4,
  },
  processingCard: { borderWidth: 1.5, borderRadius: 18, padding: 22, alignItems: "center", gap: 10, marginBottom: 16 },
  processingTitle: { fontSize: 18, fontWeight: "800", textAlign: "center" },
  processingText: { fontSize: 14, textAlign: "center" },
  matchWarning: { fontSize: 14, fontWeight: "700", textAlign: "right", marginBottom: 10 },
  coordinates: {
    fontSize: 12,
    marginTop: 6,
    textAlign: "right",
  },
  placeSearchMessage: {
    fontSize: 12,
    marginTop: -8,
    marginBottom: 8,
    textAlign: "right",
  },
  label: {
    fontSize: 14,
    fontWeight: "600",
    marginBottom: 6,
    textAlign: "right",
  },
  couponSelector: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    height: 52,
    borderRadius: 14,
    borderWidth: 1.5,
    marginBottom: 14,
  },
  selectedCouponRow: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 10,
  },
  logo: {
    width: 32,
    height: 32,
    borderRadius: 8,
  },
  selectedTextGroup: {
    alignItems: "flex-end",
  },
  couponName: {
    fontSize: 14,
    fontWeight: "700",
  },
  couponBalance: {
    fontSize: 12,
    fontWeight: "600",
  },
  placeholderText: {
    fontSize: 14,
  },
  dropdown: {
    borderRadius: 14,
    borderWidth: 1,
    marginTop: -8,
    marginBottom: 14,
    overflow: "hidden",
  },
  dropdownItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(255, 255, 255, 0.05)",
  },
  itemInfo: {
    flex: 1,
    alignItems: "flex-end",
    marginRight: 10,
  },
  itemName: {
    fontSize: 13,
    fontWeight: "700",
  },
  itemSub: {
    fontSize: 11,
    marginTop: 2,
  },
  itemLogo: {
    width: 24,
    height: 24,
    borderRadius: 6,
  },
  amountContainer: {
    marginBottom: 4,
  },
  fullUseBtn: {
    marginTop: 2,
    marginBottom: 12,
  },
  confirmBox: {
    borderWidth: 1.5,
    borderRadius: 14,
    padding: 12,
    marginTop: 2,
    marginBottom: 12,
    gap: 10,
  },
  confirmText: {
    fontSize: 13,
    fontWeight: "600",
    textAlign: "right",
    lineHeight: 19,
  },
  confirmActions: {
    flexDirection: "row-reverse",
    gap: 8,
  },
  confirmBtn: {
    flex: 1,
  },
  aiRow: { flexDirection: "row-reverse", gap: 8, marginBottom: 14 },
  aiChip: {
    flex: 1,
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1.5,
    paddingHorizontal: 10,
  },
  aiChipText: { fontSize: 13, fontWeight: "700" },
  smsSection: { gap: 4, marginBottom: 6 },
  smsInput: { minHeight: 100, textAlignVertical: "top", paddingTop: 8 },
  accordionHeader: {
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    minHeight: 48,
    marginTop: 14,
  },
  accordionTitle: { fontSize: 14, fontWeight: "700", textAlign: "right" },
  accordionBody: { marginTop: 12 },
  placeActions: { flexDirection: "row-reverse", gap: 8, marginBottom: 14 },
  placeActionBtn: { flex: 1 },
  detectedSection: { gap: 10, marginBottom: 18 },
  detectedHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  detectedTitle: { fontSize: 17, fontWeight: "800" },
  detectedCount: { fontSize: 12, fontWeight: "700" },
  usageCard: { borderWidth: 1, borderRadius: 16, padding: 12 },
  usageCardHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 4 },
  usageIndex: { fontSize: 14, fontWeight: "800" },
  duplicateSummary: { fontSize: 13, fontWeight: "600", textAlign: "right", lineHeight: 19 },
  duplicateBadge: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
    marginBottom: 6,
  },
  duplicateBadgeTitle: { fontSize: 13, fontWeight: "800", textAlign: "right" },
  duplicateBadgeReason: { fontSize: 12, textAlign: "right", marginTop: 2, lineHeight: 17 },
  duplicateDetails: { borderWidth: 1, borderRadius: 12, padding: 10, marginBottom: 8, gap: 4 },
  duplicateDetailLine: { fontSize: 13, textAlign: "right" },
  duplicateOpenLink: { flexDirection: "row-reverse", alignItems: "center", gap: 4, marginTop: 4 },
  duplicateOpenLinkText: { fontSize: 13, fontWeight: "700" },
  deleteUsage: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  detectedMapButton: {
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 9,
    marginTop: -2,
    marginBottom: 4,
  },
  detectedMapButtonText: { fontSize: 13, fontWeight: "600" },
  batchError: { fontSize: 13, fontWeight: "600", textAlign: "right" },
});
