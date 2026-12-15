import { supabase } from "@/integrations/supabase/client";

/**
 * Tell the server that something happened worth notifying someone about.
 *
 * The app reports the event; the server decides whether to send anything, to
 * whom, on which channels, and in what words. That split is deliberate: a
 * share lands in another person's notifications, which no client may write,
 * and putting the wording here would mean the copy for one kind of message
 * changes only when people install an update.
 *
 * Fire-and-forget, like the activity log: the user did the thing, and the
 * thing succeeded. A notification that failed to send must never turn into an
 * error on top of a successful action.
 */
export function notifyEvent(
  ...args:
    | [event: "share_received", payload: { couponId: number; recipientEmail: string }]
    | [event: "wallet_changed", payload: { couponId: number }]
    | [event: "usage_recorded", payload: { couponId: number; importKey: string; fullyUsed: boolean }]
): void {
  const [event, payload] = args;
  void (async () => {
    try {
      const { data } = await supabase.auth.getSession();
      if (!data.session) return;
      const { error } = await supabase.functions.invoke("notify-event", { body: { event, ...payload } });
      // Web and Edge Function deploy independently. Preserve old full-redemption
      // alerts and widget refreshes if the old function explicitly rejects the
      // new event. A timeout or an uncertain response must never send a fallback.
      if (args[0] === "usage_recorded" && error?.context instanceof Response && error.context.status === 400) {
        const failure = await error.context.clone().json().catch(() => null);
        if (failure?.error === "unknown event") {
          const { couponId, fullyUsed } = args[1];
          await supabase.functions.invoke("notify-event", {
            body: { event: fullyUsed ? "coupon_finished" : "wallet_changed", couponId },
          });
        }
      }
    } catch {
      // Deliberately silent. See above.
    }
  })();
}
