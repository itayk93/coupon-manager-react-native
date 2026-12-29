import { wrappedYear, type WrappedData } from "@/lib/wrappedRecap";
import type { BadgeUsageRow } from "@/lib/badges";
import { withoutVerifiedMirrors } from "@/lib/verifiedCouponTransactions";
import { couponUsedValue } from "@/lib/couponTotals";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { notify } from "@/lib/notify";
import { COUPON_TRANSACTION_COLUMNS, COUPON_USAGE_COLUMNS } from "@/lib/tableColumns";
import {
  effectiveUsedValue,
  isHiddenLedgerRow,
  ledgerAmountFromTransaction,
  ledgerAmountFromUsage,
  missingUsageFromLedger,
} from "@/lib/couponLedger";
import { DecryptedCoupon, invalidateCouponDetail, recordSentOp } from "./useCoupons";
import { currentCouponId, getPendingOps, projectWallet } from "@/lib/pendingOps";
import { sendOrKeep } from "@/lib/pendingSync";
import { logActivity } from "@/lib/activityLog";
import { notifyEvent } from "@/lib/notifyEvent";
import { redemptionCelebration } from "@/lib/celebrationTrigger";
import { rememberRedemption } from "@/lib/celebrationMemory";
import { pushRedemptionCelebration } from "@/components/ui/CelebrationOverlay";
import {
  monthlySavingsBreakdown,
  savingsByMonth,
  savingsRate,
  type MonthlyBreakdown,
  type TransactionLedgerRow,
  type UsageLedgerRow,
} from "@/lib/couponSavings";

/**
 * Puts the "coupon finished" scene on the widget until midnight (Israel).
 * Written before the coupon list refetches, so the widget sync that follows
 * picks it up. Cosmetic: a failure here never fails the usage itself.
 */
async function celebrateRedemption(
  queryClient: ReturnType<typeof useQueryClient>,
  couponId: number,
  rescuedAmount: number
): Promise<void> {
  // Nothing here may throw: it runs inside the mutation's onSuccess, and a throw
  // would send a usage the server already recorded down the error path, telling the
  // user it failed and inviting a second one.
  try {
    const coupon = queryClient
      .getQueriesData<DecryptedCoupon[]>({ queryKey: ["coupons"] })
      .flatMap(([, list]) => (Array.isArray(list) ? list : []))
      .find((item) => item?.id === couponId);
    // Not in the list cache (e.g. opened from a deep link): still celebrate, just
    // without the company name or rescue framing.
    const scene = redemptionCelebration(coupon ?? ({ id: couponId } as DecryptedCoupon), rescuedAmount);
    pushRedemptionCelebration(scene);
    if (!coupon) return;
    await rememberRedemption(scene.kind, scene.text, scene.until);
  } catch (error) {
    console.warn("[widget] failed to celebrate a redemption", error);
  }
}

export type ConsolidatedRow = {
  id: number | string;
  coupon_id: number;
  timestamp: string | null;
  transaction_amount: number;
  details: string;
  place_name: string | null;
  place_address: string | null;
  latitude: number | null;
  longitude: number | null;
  source_table: "coupon_usage" | "coupon_transaction" | "sum_row";
};

export type CouponUsageStats = {
  usageCountByCoupon: Record<number, number>;
  usageCountByCompany: Record<string, number>;
  latestUsageByCoupon: Record<number, number>;
  latestUsageByCompany: Record<string, number>;
};

type CachedCouponPlace = {
  normalized_name: string | null;
  place_name: string | null;
  place_address: string | null;
  latitude: number | null;
  longitude: number | null;
};

function normalizePlaceName(value: string): string {
  return value
    .trim()
    .toLocaleLowerCase("he-IL")
    .replace(/["'׳״.,()\-]/g, " ")
    .replace(/\s+/g, " ");
}

/**
 * Aggregates actual coupon usage counts and latest usage timestamps
 * across coupon_usage and coupon_transaction for all coupons belonging to the user.
 */
export function useCouponUsageStats(coupons: DecryptedCoupon[] = []) {
  const { user } = useAuth();

  return useQuery({
    queryKey: ["coupon_usage_stats", user?.id, coupons.map((c) => `${c.id}:${couponUsedValue(c)}`).join(",")],
    queryFn: async (): Promise<CouponUsageStats> => {
      if (!user || coupons.length === 0) {
        return {
          usageCountByCoupon: {},
          usageCountByCompany: {},
          latestUsageByCoupon: {},
          latestUsageByCompany: {},
        };
      }

      const couponIds = coupons.map((c) => c.id);

      // Counted in the database: one row per coupon instead of every ledger
      // row of the wallet, and no 1000-row cap cutting a busy wallet short.
      // The hidden Multipass audit rows are left out there, by the same rule
      // as isHiddenLedgerRow().
      const { data, error } = await supabase.rpc("coupon_usage_stats", { p_coupon_ids: couponIds });
      if (error) throw error;

      const usageCountByCoupon: Record<number, number> = {};
      const latestUsageByCoupon: Record<number, number> = {};

      for (const row of data || []) {
        usageCountByCoupon[row.coupon_id] = row.usage_count;
        for (const stamp of [row.latest_usage, row.latest_transaction]) {
          if (!stamp) continue;
          const ts = new Date(stamp).getTime();
          if (!isNaN(ts)) {
            latestUsageByCoupon[row.coupon_id] = Math.max(latestUsageByCoupon[row.coupon_id] || 0, ts);
          }
        }
      }

      // If a coupon has used_value > 0 but no explicit rows
      coupons.forEach((coupon) => {
        if (couponUsedValue(coupon) > 0) {
          if (!usageCountByCoupon[coupon.id]) {
            usageCountByCoupon[coupon.id] = 1;
          }
          if (!latestUsageByCoupon[coupon.id] && coupon.date_added) {
            const ts = new Date(coupon.date_added).getTime();
            if (!isNaN(ts)) {
              latestUsageByCoupon[coupon.id] = ts;
            }
          }
        }
      });

      const usageCountByCompany: Record<string, number> = {};
      const latestUsageByCompany: Record<string, number> = {};
      coupons.forEach((coupon) => {
        const company = (coupon.company || "").trim();
        if (company) {
          const count = usageCountByCoupon[coupon.id] || 0;
          usageCountByCompany[company] = (usageCountByCompany[company] || 0) + count;
          const latest = latestUsageByCoupon[coupon.id] || 0;
          latestUsageByCompany[company] = Math.max(latestUsageByCompany[company] || 0, latest);
        }
      });

      return {
        usageCountByCoupon,
        usageCountByCompany,
        latestUsageByCoupon,
        latestUsageByCompany,
      };
    },
    enabled: !!user && coupons.length > 0,
  });
}

const LEDGER_PAGE = 1000;

/** Every row of a ledger table for these coupons, past PostgREST's 1000-row cap. */
async function fetchLedger<T>(table: "coupon_usage" | "coupon_transaction", columns: string, ids: number[]): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += LEDGER_PAGE) {
    const { data, error } = await supabase
      .from(table)
      .select(columns)
      .in("coupon_id", ids)
      .order("id")
      .range(from, from + LEDGER_PAGE - 1);
    if (error) throw error;
    rows.push(...((data ?? []) as T[]));
    if (!data || data.length < LEDGER_PAGE) return rows;
  }
}

/** Savings per month by when the money was spent (see `savingsByMonth`). */
export function useSavingsByMonth(coupons: DecryptedCoupon[] = []) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["savings_by_month", user?.id, coupons.map((c) => `${c.id}:${couponUsedValue(c)}:${c.cost}`).join(",")],
    queryFn: async (): Promise<Record<string, number>> => {
      const ids = coupons.filter((c) => savingsRate(c) > 0 && couponUsedValue(c) > 0).map((c) => c.id);
      if (ids.length === 0) return {};
      const [usage, transactions] = await Promise.all([
        fetchLedger<UsageLedgerRow>("coupon_usage", "id, coupon_id, timestamp, used_amount, details, action", ids),
        fetchLedger<TransactionLedgerRow>(
          "coupon_transaction",
          "id, coupon_id, transaction_date, usage_amount, recharge_amount, location, source, reference_number",
          ids
        ),
      ]);
      return savingsByMonth(coupons, usage, transactions);
    },
    enabled: !!user && coupons.length > 0,
  });
}

/**
 * Every usage moment across the wallet, for the streak and the badges.
 * Both ledger tables, the hidden audit rows left out, and the same
 * "prior usage" fill-in as useCouponUsageStats for coupons whose spending
 * predates their history rows.
 */
export function useUsageTimestamps(coupons: DecryptedCoupon[] = []) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["usage_timestamps", user?.id, coupons.map((c) => `${c.id}:${couponUsedValue(c)}`).join(",")],
    queryFn: async (): Promise<BadgeUsageRow[]> => {
      const ids = coupons.map((c) => c.id);
      if (ids.length === 0) return [];
      const [usage, transactions] = await Promise.all([
        fetchLedger<UsageLedgerRow>("coupon_usage", "id, coupon_id, timestamp, details, action", ids),
        fetchLedger<TransactionLedgerRow>(
          "coupon_transaction",
          "id, coupon_id, transaction_date, usage_amount, recharge_amount, location, source, reference_number",
          ids
        ),
      ]);
      const rows: BadgeUsageRow[] = [];
      for (const u of usage) {
        if (isHiddenLedgerRow(u.details || u.action || "")) continue;
        const ts = Date.parse(u.timestamp ?? "");
        if (!Number.isNaN(ts)) rows.push({ coupon_id: Number(u.coupon_id), timestamp: ts });
      }
      for (const t of withoutVerifiedMirrors(transactions)) {
        if (isHiddenLedgerRow(t.location || t.source || "")) continue;
        const ts = Date.parse(t.transaction_date ?? "");
        if (!Number.isNaN(ts)) rows.push({ coupon_id: Number(t.coupon_id), timestamp: ts });
      }
      // Spending that predates the ledger rows still happened; the same
      // fill-in rule as useCouponUsageStats.
      const seen = new Set(rows.map((r) => r.coupon_id));
      for (const c of coupons) {
        if (couponUsedValue(c) > 0 && !seen.has(Number(c.id)) && c.date_added) {
          const ts = Date.parse(c.date_added);
          if (!Number.isNaN(ts)) rows.push({ coupon_id: Number(c.id), timestamp: ts });
        }
      }
      return rows;
    },
    enabled: !!user && coupons.length > 0,
  });
}

/** Full monthly breakdown (saved, gifts, missing cost, top company, rescues). */
export function useMonthlyBreakdown(coupons: DecryptedCoupon[] = []) {
  const { user } = useAuth();
  return useQuery({
    queryKey: [
      "monthly_breakdown",
      user?.id,
      coupons.map((c) => `${c.id}:${couponUsedValue(c)}:${c.cost ?? "null"}:${c.status}`).join(","),
    ],
    queryFn: async (): Promise<Record<string, MonthlyBreakdown>> => {
      const ids = coupons
        .filter((c) => couponUsedValue(c) > 0 || (c.is_one_time && c.status === "נוצל"))
        .map((c) => c.id);
      if (ids.length === 0) return {};
      const [usage, transactions] = await Promise.all([
        fetchLedger<UsageLedgerRow>("coupon_usage", "id, coupon_id, timestamp, used_amount, details, action", ids),
        fetchLedger<TransactionLedgerRow>(
          "coupon_transaction",
          "id, coupon_id, transaction_date, usage_amount, recharge_amount, location, source, reference_number",
          ids
        ),
      ]);
      return monthlySavingsBreakdown(coupons, usage, transactions);
    },
    enabled: !!user && coupons.length > 0,
  });
}

/** The year's Wrapped numbers: the ledger for every coupon that was spent from, folded by `wrappedYear`. */
export function useWrappedYear(coupons: DecryptedCoupon[] = [], year: number | null) {
  const { user } = useAuth();
  return useQuery({
    queryKey: [
      "wrapped_year",
      user?.id,
      year,
      coupons.map((c) => `${c.id}:${couponUsedValue(c)}:${c.cost ?? "null"}:${c.status}`).join(","),
    ],
    queryFn: async (): Promise<WrappedData> => {
      const ids = coupons.filter((c) => couponUsedValue(c) > 0).map((c) => c.id);
      const [usage, transactions] =
        ids.length === 0
          ? [[], []]
          : await Promise.all([
              fetchLedger<UsageLedgerRow>("coupon_usage", "id, coupon_id, timestamp, used_amount, details, action", ids),
              fetchLedger<TransactionLedgerRow>(
                "coupon_transaction",
                "id, coupon_id, transaction_date, usage_amount, recharge_amount, location, source, reference_number",
                ids
              ),
            ]);
      return wrappedYear(coupons, usage, transactions, year as number);
    },
    enabled: !!user && year !== null && coupons.length > 0,
  });
}

// Full usage & transaction history for a single coupon
export function useCouponUsageHistory(coupon: DecryptedCoupon | null) {
  return useQuery({
    // The synthetic "prior usage" and summary rows depend on the current
    // coupon total as well as the ledger rows. Keeping the amounts in the key
    // prevents a freshly inserted usage row from being combined with a stale
    // coupon.used_value while the coupon query catches up.
    queryKey: ["coupon_usage", coupon?.id, coupon?.value, coupon?.used_value],
    queryFn: async (): Promise<ConsolidatedRow[]> => {
      if (!coupon) return [];

      const couponId = coupon.id;

      const [usageResult, transactionResult, placesResult] = await Promise.all([
        supabase
          .from("coupon_usage")
          .select(COUPON_USAGE_COLUMNS)
          .eq("coupon_id", couponId),
        supabase
          .from("coupon_transaction")
          .select(COUPON_TRANSACTION_COLUMNS)
          .eq("coupon_id", couponId),
        (supabase as any)
          .from("coupon_places")
          .select("normalized_name,place_name,place_address,latitude,longitude"),
      ]);

      if (usageResult.error) throw usageResult.error;
      if (transactionResult.error) throw transactionResult.error;
      if (placesResult.error) throw placesResult.error;

      const usageData = usageResult.data;
      const txData = transactionResult.data;
      const placesByName = new Map<string, CachedCouponPlace>();
      ((placesResult.data || []) as CachedCouponPlace[]).forEach((place) => {
        if (place.normalized_name) placesByName.set(normalizePlaceName(place.normalized_name), place);
        if (place.place_name) placesByName.set(normalizePlaceName(place.place_name), place);
      });

      const rows: ConsolidatedRow[] = [];
      const ledgerAmounts: number[] = [];

      (usageData || []).forEach((u) => {
        const details = u.details || u.action || "שימוש בקופון";
        if (isHiddenLedgerRow(details)) return;
        const amount = ledgerAmountFromUsage(u.used_amount);
        ledgerAmounts.push(amount);
        rows.push({
          id: u.id,
          coupon_id: u.coupon_id,
          timestamp: u.timestamp,
          transaction_amount: amount,
          details,
          place_name: u.place_name,
          place_address: u.place_address,
          latitude: u.latitude,
          longitude: u.longitude,
          source_table: "coupon_usage",
        });
      });

      withoutVerifiedMirrors(txData || []).forEach((t) => {
        const amount = ledgerAmountFromTransaction(t.recharge_amount, t.usage_amount);
        const details = t.location || t.source || "עסקת קופון";
        if (isHiddenLedgerRow(details)) return;
        const cachedPlace = t.location
          ? placesByName.get(normalizePlaceName(t.location))
          : undefined;
        ledgerAmounts.push(amount);
        rows.push({
          id: t.id,
          coupon_id: t.coupon_id,
          timestamp: t.transaction_date || new Date().toISOString(),
          transaction_amount: amount,
          details,
          place_name: cachedPlace?.place_name || t.location || null,
          place_address: cachedPlace?.place_address || t.location || null,
          latitude: cachedPlace?.latitude ?? null,
          longitude: cachedPlace?.longitude ?? null,
          source_table: "coupon_transaction",
        });
      });

      // Multipass and legacy imports can update coupon.used_value without a
      // matching history row. Keep that prior usage visible after later manual
      // rows are added instead of dropping it as soon as the ledger is non-empty.
      const missingUsage = missingUsageFromLedger(
        coupon.value,
        coupon.used_value,
        ledgerAmounts
      );
      if (missingUsage > 0) {
        rows.push({
          id: `unrecorded-usage-${coupon.id}`,
          coupon_id: coupon.id,
          timestamp: coupon.date_added || new Date().toISOString(),
          transaction_amount: -missingUsage,
          details: "שימוש קודם בקופון",
          place_name: null,
          place_address: null,
          latitude: null,
          longitude: null,
          source_table: "coupon_usage",
        });
      }

      rows.sort((a, b) => {
        if (!a.timestamp) return 1;
        if (!b.timestamp) return -1;
        return new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime();
      });

      // Summary / remaining balance row
      const effectiveUsed = effectiveUsedValue(
        coupon.value,
        coupon.used_value,
        ledgerAmounts
      );
      const remainingBalance = Math.max(0, coupon.value - effectiveUsed);
      rows.push({
        id: `sum-${coupon.id}`,
        coupon_id: coupon.id,
        timestamp: null,
        transaction_amount: remainingBalance,
        details: "סה״כ יתרה בקופון",
        place_name: null,
        place_address: null,
        latitude: null,
        longitude: null,
        source_table: "sum_row",
      });

      return rows;
    },
    enabled: !!coupon,
  });
}

export function useRecordUsage() {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  const singleMutation = useMutation({
    networkMode: "always",
    mutationFn: async ({
      couponId,
      usedAmount,
      details,
      placeName,
      placeAddress,
      latitude,
      longitude,
      timestamp,
      importKey,
    }: {
        couponId: number;
        usedAmount: number;
        details?: string;
        placeName?: string;
        placeAddress?: string;
        latitude?: number | null;
        longitude?: number | null;
        timestamp?: string | null;
        // One key per submit intent, minted and held by the caller
        // (createUsageIntentKeyHolder): a retried or double-tapped
        // submission reuses it, and the server recognises the replay.
        // Server support: migration 20261114190000.
        importKey: string;
    }) => {
      if (!user) throw new Error("Not authenticated");
      // A screen opened on a coupon before it synced still holds its temporary id.
      const id = currentCouponId(couponId);

      // One transaction on the server: the coupon row is locked, the ledger
      // row inserted, and used_value written from the locked read. Doing it as
      // three calls from here let two concurrent usages both start from the
      // same balance, so the second write silently dropped the first.
      // The same key goes with it if it has to wait for a connection.
      const known = () => projectWallet(
        queryClient.getQueryData<DecryptedCoupon[]>(["coupons", user.id]) ?? [], getPendingOps(),
      ).find((coupon) => coupon.id === id);
      const op = {
        kind: "usage" as const, key: importKey, couponId: id, company: known()?.company ?? "", amount: usedAmount,
        usage: { details, placeName, placeAddress, latitude, longitude, timestamp },
      };
      const sent = await sendOrKeep(user.id, op);
      if (sent?.usage) {
        recordSentOp(queryClient, user.id, op, sent);
        return { ...sent.usage, kept: false, couponId: id };
      }
      const coupon = known();
      return { newUsed: coupon ? couponUsedValue(coupon) : usedAmount, fullyUsed: coupon?.status === "נוצל", kept: true, couponId: id };
    },
    onSuccess: async (data, variables) => {
      // The coupon the usage belongs to now, not the temporary id the screen held.
      const { couponId } = data;
      if (data.kept) {
        if (data.fullyUsed) await celebrateRedemption(queryClient, couponId, variables.usedAmount);
        return;
      }
      logActivity("record_coupon_usage", {
        couponId,
        metadata: { fully_used: data.fullyUsed },
      });
      notifyEvent("usage_recorded", {
        couponId, importKey: variables.importKey, fullyUsed: data.fullyUsed,
      });
      if (data.fullyUsed) {
        await celebrateRedemption(queryClient, couponId, variables.usedAmount);
      }
      queryClient.invalidateQueries({ queryKey: ["coupon_usage", couponId] });
      queryClient.invalidateQueries({ queryKey: ["coupon_usage_stats"] });
      queryClient.invalidateQueries({ queryKey: ["coupons"] });
      invalidateCouponDetail(queryClient, couponId);
    },
    onError: (error: any) => {
      notify.error("שגיאה ברישום השימוש", error.message);
    },
  });

  const batchMutation = useMutation({
    mutationFn: async ({ couponId, usages, importId }: {
      couponId: number;
      usages: Array<{ amount: number; details: string; placeName: string; placeAddress: string; latitude: number | null; longitude: number | null; usedAt: string | null }>;
      // One key per submit intent, minted and held by the caller
      // (createUsageIntentKeyHolder): a retried or double-tapped batch reuses
      // it, and the server recognises the replay.
      importId: string;
    }) => {
      if (!user) throw new Error("Not authenticated");
      const { data, error } = await supabase.rpc("record_coupon_usage_batch", {
        p_coupon_id: couponId,
        p_import_key: importId,
        p_usages: usages.map((item) => ({
          amount: item.amount, details: item.details, place_name: item.placeName,
          place_address: item.placeAddress, latitude: item.latitude,
          longitude: item.longitude, used_at: item.usedAt,
        })),
      });
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      return { newUsed: Number(row?.new_used || 0), fullyUsed: Boolean(row?.fully_used), insertedCount: Number(row?.inserted_count || 0), importId };
    },
    onSuccess: async (data, variables) => {
      logActivity("record_coupon_usage", { couponId: variables.couponId, metadata: { batch: true, count: data.insertedCount } });
      // A duplicate-only import wrote no usage. One alert per committed batch,
      // not one per scanned row.
      if (data.insertedCount > 0) {
        notifyEvent("usage_recorded", {
          couponId: variables.couponId, importKey: data.importId, fullyUsed: data.fullyUsed,
        });
        if (data.fullyUsed) {
          const rescued = variables.usages.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
          await celebrateRedemption(queryClient, variables.couponId, rescued);
        }
      }
      queryClient.invalidateQueries({ queryKey: ["coupon_usage", variables.couponId] });
      queryClient.invalidateQueries({ queryKey: ["coupon_usage_stats"] });
      queryClient.invalidateQueries({ queryKey: ["coupons"] });
      invalidateCouponDetail(queryClient, variables.couponId);
    },
    onError: (error: any) => notify.error("שגיאה ברישום השימושים", error.message),
  });

  return { ...singleMutation, mutateBatchAsync: batchMutation.mutateAsync, isBatchPending: batchMutation.isPending };
}

export function useDeleteTransactionRecord() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      recordId,
      sourceTable,
      couponId,
    }: {
      recordId: number | string;
      sourceTable: "coupon_usage" | "coupon_transaction" | "sum_row";
      couponId: number;
    }) => {
      // A synthetic row (unrecorded prior usage) has no ledger record to delete. It
      // used to return success, so the screen said "the record was deleted" and the
      // balance stayed as it was.
      if (typeof recordId === "string") throw new Error("לא ניתן למחוק רשומה זו");

      // One call: the database deletes the row and recomputes the balance in
      // the same transaction, by the same rules as couponLedger.ts. Doing it
      // from here took five round trips, and a dropped connection between the
      // delete and the balance write left the two out of step.
      const { error } = await supabase.rpc("delete_coupon_ledger_record", {
        p_coupon_id: couponId,
        p_source: sourceTable,
        p_record_id: recordId,
      });
      if (error) throw error;

      return { couponId };
    },
    onSuccess: (_data, variables) => {
      logActivity("delete_coupon_usage_record", {
        couponId: variables.couponId,
        metadata: { source: variables.sourceTable },
      });
      notifyEvent("wallet_changed", { couponId: variables.couponId });
      queryClient.invalidateQueries({ queryKey: ["coupon_usage", variables.couponId] });
      queryClient.invalidateQueries({ queryKey: ["coupon_usage_stats"] });
      queryClient.invalidateQueries({ queryKey: ["coupons"] });
      invalidateCouponDetail(queryClient, variables.couponId);
    },
    onError: (error: any) => {
      notify.error("שגיאה במחיקת הרשומה", error.message);
    },
  });
}
