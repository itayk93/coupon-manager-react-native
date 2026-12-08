import { Platform } from "react-native";
import * as BackgroundTask from "expo-background-task";
import * as Notifications from "expo-notifications";
import * as TaskManager from "expo-task-manager";
import { isWidgetSupported } from "../../modules/coupon-widget";
import { refreshWidget } from "./widgetBackgroundTask";

const NAME = "coupon-widget-notification-refresh";
const foregroundListeners = new Set<() => void>();

/**
 * Subscribe to background/silent push refresh triggers while the app is mounted
 * so React Query's cached wallet stays in sync alongside shared widget storage.
 */
export function onWidgetNotificationRefresh(listener: () => void): () => void {
  foregroundListeners.add(listener);
  return () => {
    foregroundListeners.delete(listener);
  };
}

function notifyForegroundListeners(): void {
  for (const listener of foregroundListeners) {
    try {
      listener();
    } catch {
      // Listener errors must not break the background task result.
    }
  }
}

if (Platform.OS !== "web" && !TaskManager.isTaskDefined(NAME)) {
  TaskManager.defineTask(NAME, async ({ error }) => {
    if (error || !isWidgetSupported) {
      return Notifications.BackgroundNotificationTaskResult.Failed;
    }
    const result = await refreshWidget();
    notifyForegroundListeners();
    return result === BackgroundTask.BackgroundTaskResult.Success
      ? Notifications.BackgroundNotificationTaskResult.NewData
      : Notifications.BackgroundNotificationTaskResult.Failed;
  });
}

export async function registerWidgetNotificationTask(): Promise<void> {
  if (!isWidgetSupported) return;
  if (!(await TaskManager.isTaskRegisteredAsync(NAME))) {
    await Notifications.registerTaskAsync(NAME);
  }
}
