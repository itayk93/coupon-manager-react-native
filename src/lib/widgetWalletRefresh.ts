import type { QueryClient } from "@tanstack/react-query";

/** Refresh the authoritative wallet once per in-flight notification burst.
 * Scope the query to the current app account, never all cached accounts.
 * This does not promise a background wake or an immediate WidgetKit redraw.
 */
export function createWidgetWalletRefresh(queryClient: QueryClient, userId: number) {
  let active = true;
  let pending: Promise<void> | null = null;
  let again = false;
  return {
    refresh(): Promise<void> {
      if (!active) return Promise.resolve();
      if (pending) { again = true; return pending; }
      pending = Promise.resolve().then(async () => {
        do {
          again = false;
          if (!active) return;
          await queryClient.invalidateQueries({ queryKey: ["coupons", userId], exact: true });
        } while (active && again);
      }).finally(() => { pending = null; });
      return pending;
    },
    stop() { active = false; },
  };
}
