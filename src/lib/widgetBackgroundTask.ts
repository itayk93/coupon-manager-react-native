import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as BackgroundTask from "expo-background-task";
import * as TaskManager from "expo-task-manager";
import { isWidgetSupported } from "../../modules/coupon-widget";
import { supabase } from "@/integrations/supabase/client";
import { loadCouponLedgerBalances } from "@/lib/loadCouponLedgerBalances";
import { couponVault } from "@/lib/couponVault";
import { syncWidget } from "@/lib/widgetSync";
import type { DecryptedCoupon } from "@/types/coupon";

const TASK_NAME = "coupon-widget-background-refresh";
export const WIDGET_BACKGROUND_REFRESH_INTERVAL_MINUTES = 15;
const REGISTERED_INTERVAL_KEY = "widget_bg_refresh_interval_v1";

let generation = 0;
let registration = Promise.resolve();

/** Prevents work started before logout from restoring private widget data. */
export function widgetWriteGuard(): () => boolean {
  const current = generation;
  return () => generation === current;
}

async function readStoredInterval(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(REGISTERED_INTERVAL_KEY);
  } catch {
    return null;
  }
}

async function writeStoredInterval(value: string | null): Promise<void> {
  try {
    if (value === null) await AsyncStorage.removeItem(REGISTERED_INTERVAL_KEY);
    else await AsyncStorage.setItem(REGISTERED_INTERVAL_KEY, value);
  } catch {
    // Non-fatal in tests or restricted storage environments.
  }
}

export async function refreshWidget(): Promise<BackgroundTask.BackgroundTaskResult> {
  const mayWrite = widgetWriteGuard();
  try {
    const { data: { session }, error } = await supabase.auth.getSession();
    if (error) throw error;
    if (!session?.user?.email || !mayWrite()) return BackgroundTask.BackgroundTaskResult.Success;
    const userId = session.user.id;
    const [coupons, companies, profile] = await Promise.all([
      couponVault<DecryptedCoupon[]>({ action: "list" }),
      supabase.from("companies").select("name,image_path"),
      supabase.from("users").select("created_at").eq("email", session.user.email.toLowerCase()).maybeSingle(),
    ]);
    if (companies.error) throw companies.error;
    if (profile.error) throw profile.error;
    const images: Record<string, string | null> = {};
    for (const company of companies.data ?? []) if (company.name) images[company.name] = company.image_path;
    const projectedCoupons = await loadCouponLedgerBalances(coupons);
    await syncWidget(projectedCoupons, images, profile.data?.created_at ?? null, async () => {
      if (!mayWrite()) return false;
      const { data, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      return mayWrite() && data.session?.user.id === userId;
    });
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch (error) {
    console.warn("[widget] background refresh failed", error);
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
}

if (Platform.OS !== "web" && !TaskManager.isTaskDefined(TASK_NAME)) {
  TaskManager.defineTask(TASK_NAME, refreshWidget);
}

export function startWidgetBackgroundRefresh(): Promise<void> {
  if (!isWidgetSupported) return Promise.resolve();
  const mayWrite = widgetWriteGuard();
  const operation = registration
    .catch((error) => {
      console.warn("[widget] task registration failed", error);
    })
    .then(async () => {
      if (!mayWrite()) return;
      const target = String(WIDGET_BACKGROUND_REFRESH_INTERVAL_MINUTES);
      const isRegistered = await TaskManager.isTaskRegisteredAsync(TASK_NAME);
      const storedInterval = await readStoredInterval();
      if (isRegistered && storedInterval === target) return;
      // Re-register existing 60-minute installs down to the 15-minute OS minimum.
      if (isRegistered) {
        await BackgroundTask.unregisterTaskAsync(TASK_NAME);
      }
      if (!mayWrite()) return;
      await BackgroundTask.registerTaskAsync(TASK_NAME, {
        minimumInterval: WIDGET_BACKGROUND_REFRESH_INTERVAL_MINUTES,
      });
      await writeStoredInterval(target);
    });
  registration = operation;
  return operation;
}

export function stopWidgetBackgroundRefresh(): Promise<void> {
  generation++;
  if (!isWidgetSupported) return Promise.resolve();
  const operation = registration
    .catch((error) => {
      console.warn("[widget] task registration failed", error);
    })
    .then(async () => {
      if (await TaskManager.isTaskRegisteredAsync(TASK_NAME)) {
        await BackgroundTask.unregisterTaskAsync(TASK_NAME);
      }
      await writeStoredInterval(null);
    });
  registration = operation;
  return operation;
}
