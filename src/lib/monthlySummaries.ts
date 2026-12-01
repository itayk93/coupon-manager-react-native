import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "@/integrations/supabase/client";
import type { MonthlyRecap } from "./monthlyRecap";

export const MONTHLY_SUMMARY_DEFINITION_VERSION = 1;
const LAST_SEEN_KEY = "monthly_recap_last_seen:v1";
const YEARLY_LAST_SEEN_KEY = "yearly_recap_last_seen:v1";

export type MonthlySummaryRow = {
  id?: number;
  user_id: number;
  month: string;
  saved: number;
  gifts_used: number;
  lost_value: number;
  lost_count: number;
  usage_count: number;
  one_time_count: number;
  missing_cost_count: number;
  rescued_count: number;
  top_company: string | null;
  top_coupon_name: string | null;
  previous_saved: number;
  definition_version: number;
  computed_at: string;
  seen_at: string | null;
};

// Typed accessor without modifying generated Database types.
const table = () => (supabase as unknown as { from: (name: string) => any }).from("monthly_summaries");

export async function fetchMonthlySummaries(userId: number): Promise<MonthlySummaryRow[]> {
  const { data, error } = await table()
    .select(
      "id,user_id,month,saved,gifts_used,lost_value,lost_count,usage_count,one_time_count,missing_cost_count,rescued_count,top_company,top_coupon_name,previous_saved,definition_version,computed_at,seen_at"
    )
    .eq("user_id", userId)
    .order("month", { ascending: false });
  if (error) throw error;
  return (data ?? []) as MonthlySummaryRow[];
}

export async function upsertMonthlySummary(
  userId: number,
  recap: MonthlyRecap,
  seenAt?: string | null
): Promise<MonthlySummaryRow | null> {
  const payload: Record<string, unknown> = {
    user_id: userId,
    month: recap.key,
    saved: Math.round(recap.saved * 100) / 100,
    gifts_used: Math.round(recap.giftsUsed * 100) / 100,
    lost_value: Math.round(recap.lostValue * 100) / 100,
    lost_count: recap.lostCount,
    usage_count: recap.usageCount,
    one_time_count: recap.oneTimeCount,
    missing_cost_count: recap.missingCostCount,
    rescued_count: recap.rescuedCount,
    top_company: recap.topCompany,
    top_coupon_name: recap.topCouponName,
    previous_saved: Math.round(recap.previousSaved * 100) / 100,
    definition_version: MONTHLY_SUMMARY_DEFINITION_VERSION,
    computed_at: new Date().toISOString(),
  };
  if (seenAt !== undefined) {
    payload.seen_at = seenAt;
  }

  const { data, error } = await table()
    .upsert(payload, { onConflict: "user_id,month" })
    .select()
    .maybeSingle();
  if (error) {
    console.warn("[monthlySummaries] upsert failed", error);
    return null;
  }
  return (data ?? null) as MonthlySummaryRow | null;
}

export async function getLocalLastSeenMonth(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(LAST_SEEN_KEY);
  } catch {
    return null;
  }
}

export async function setLocalLastSeenMonth(ym: string): Promise<void> {
  try {
    const existing = await AsyncStorage.getItem(LAST_SEEN_KEY);
    if (!existing || ym > existing) {
      await AsyncStorage.setItem(LAST_SEEN_KEY, ym);
    }
  } catch {
    // non-fatal
  }
}

export async function getLocalLastSeenYear(): Promise<number | null> {
  try {
    const raw = await AsyncStorage.getItem(YEARLY_LAST_SEEN_KEY);
    const year = raw ? Number(raw) : NaN;
    return Number.isFinite(year) ? year : null;
  } catch {
    return null;
  }
}

export async function setLocalLastSeenYear(year: number): Promise<void> {
  try {
    const existing = await getLocalLastSeenYear();
    if (existing == null || year > existing) {
      await AsyncStorage.setItem(YEARLY_LAST_SEEN_KEY, String(year));
    }
  } catch {
    // non-fatal
  }
}

export async function markMonthlySummarySeen(
  userId: number | null | undefined,
  recap: MonthlyRecap
): Promise<void> {
  await setLocalLastSeenMonth(recap.key);
  if (!userId) return;
  const nowIso = new Date().toISOString();
  await upsertMonthlySummary(userId, recap, nowIso);
}
