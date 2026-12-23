import { useSyncExternalStore } from "react";
import { getPendingOps, subscribePendingOps } from "@/lib/pendingOps";

/** What the person did without a connection and the server does not have yet. */
export function usePendingOps() {
  return useSyncExternalStore(subscribePendingOps, getPendingOps, getPendingOps);
}
