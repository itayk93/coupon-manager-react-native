import { loadCouponLedgerBalances } from "@/lib/loadCouponLedgerBalances";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { matchCompanyName } from "@/lib/companyMatch";
import { knownCompanyNames as knownCompanyNamesFrom } from "@/lib/knownCompanies";
import { useAuth } from "@/contexts/AuthContext";
import { notify } from "@/lib/notify";
import { couponVault } from "@/lib/couponVault";
import { couponDetailKey } from "@/lib/couponQueryKeys";
import { logActivity } from "@/lib/activityLog";
import { loadOfflineCoupons, saveOfflineCoupons } from "@/lib/offlineCoupons";
import { loadWallet } from "@/lib/loadWallet";
import { isNetworkFailure } from "@/lib/connection";
import { applyOp, cancelPendingDeletes, currentCouponId, dropPendingDeletes, getPendingOps, pendingStructureOps, projectCouponDetail, projectWallet, temporaryCouponId, temporaryPublicId, type OpDraft } from "@/lib/pendingOps";
import { sendOrKeep, type OpResult } from "@/lib/pendingSync";
import { makeUsageImportKey } from "@/lib/usageImportKey";
import { usePendingOps } from "@/hooks/usePendingOps";
import { useCallback } from "react";
import { mergeCouponIntoWallet, restoreCouponRow, withServerUsageTotal } from "@/lib/walletCache";
import { israelDateKey } from "@/lib/israelTime";
import type { DecryptedCoupon } from "@/types/coupon";

/**
 * The calendar day a coupon expires on.
 *
 * A date-only value ("2026-12-31") is already the day the user picked. A full
 * timestamp is an instant, and its UTC date is a day early in Israel: midnight on
 * 31.12 in Jerusalem is 22:00 on 30.12 UTC, so cutting the string at the T saved
 * the wrong day.
 */
function expirationDay(value: string): string {
  const text = value.trim();
  if (!text.includes("T")) return text.slice(0, 10);
  const stamp = Date.parse(text);
  if (!Number.isFinite(stamp)) return text.slice(0, 10);
  return israelDateKey(new Date(stamp));
}

export type { DecryptedCoupon };

/**
 * How long a fetched wallet counts as fresh. Every list call makes the vault
 * decrypt every coupon, and over twenty screens read this query — without a
 * window each screen change refetched the whole wallet. Edits made in the app
 * write straight into the cache, pull-to-refresh bypasses the window, and
 * server-side changes (usage, sales, auto-update) still invalidate it.
 */
export const COUPONS_STALE_TIME = 5 * 60 * 1000;

/**
 * Puts the coupon the vault returned into the cached wallet, in place of the
 * old copy (or at the top when new), so a single edit does not refetch and
 * re-decrypt the whole list.
 */
function writeCouponToCache(
  queryClient: ReturnType<typeof useQueryClient>,
  userId: number | undefined,
  coupon: DecryptedCoupon
) {
  const previous = queryClient.getQueryData<DecryptedCoupon[]>(["coupons", userId])?.find(c => c.id === coupon.id);
  const projected = { ...coupon, ledger_used_value: coupon.ledger_used_value ?? previous?.ledger_used_value };
  const wallet = queryClient.setQueryData<DecryptedCoupon[]>(["coupons", userId], (current) =>
    current ? mergeCouponIntoWallet(current, projected) : current
  );
  // No refetch follows any more, so the offline mirror is refreshed here —
  // otherwise a wallet opened without signal would show the pre-edit copy.
  if (wallet && userId !== undefined) void saveOfflineCoupons(userId, wallet);

  // The detail screen keys the coupon by its public id or its numeric id,
  // whichever the route carried, so match on the coupon itself.
  queryClient.setQueriesData<DecryptedCoupon>(
    { queryKey: ["coupon"], predicate: (query) => (query.state.data as DecryptedCoupon | undefined)?.id === coupon.id },
    (current) => (current ? { ...projected, ledger_used_value: projected.ledger_used_value ?? current.ledger_used_value, is_shared_with_me: current.is_shared_with_me } : current)
  );
}

/**
 * Puts an action the server accepted into the cached wallet and its copy on the
 * phone, so both are right even if the connection drops before the refetch.
 */
export function recordSentOp(
  queryClient: ReturnType<typeof useQueryClient>,
  userId: number,
  op: OpDraft,
  result: OpResult,
) {
  if (result.coupon) {
    writeCouponToCache(queryClient, userId, op.kind === "create" ? { ...result.coupon, is_shared_with_me: false } : result.coupon);
    return;
  }
  // The server's own total wins when it sent one: a usage the server had already
  // recorded was in a wallet fetched after it, and adding the amount again showed
  // the purchase twice and saved that wrong balance to the phone.
  const server = op.kind === "usage" && result.usage && result.usage.newUsed > 0 ? result.usage : null;
  const wallet = queryClient.setQueryData<DecryptedCoupon[]>(["coupons", userId], (current) => {
    if (!current) return current;
    if (!server) return applyOp(current, op);
    return current.map((coupon) => (coupon.id === op.couponId
      ? withServerUsageTotal(coupon, server.newUsed, server.fullyUsed)
      : coupon));
  });
  if (wallet) void saveOfflineCoupons(userId, wallet);
  // The detail entry is written here too, the way writeCouponToCache writes it
  // for a create or an edit. Left to its refetch, an open detail showed the
  // pre-usage balance for a request's length while the list already had the new
  // one, and the two screens disagreed about money.
  if (server) {
    queryClient.setQueriesData<DecryptedCoupon>(
      { queryKey: ["coupon"], predicate: (query) => (query.state.data as DecryptedCoupon | undefined)?.id === op.couponId },
      (current) => (current ? withServerUsageTotal(current, server.newUsed, server.fullyUsed) : current)
    );
  }
}

/** The coupon as the person sees it, including what has not been sent yet. */
function knownCoupon(queryClient: ReturnType<typeof useQueryClient>, userId: number, id: number) {
  const wallet = queryClient.getQueryData<DecryptedCoupon[]>(["coupons", userId]) ?? [];
  return projectWallet(wallet, getPendingOps()).find((coupon) => coupon.id === id);
}

export function useCoupons() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const pending = usePendingOps();

  return useQuery({
    queryKey: ["coupons", user?.id],
    queryFn: async ({ signal }) => {
      if (!user) throw new Error("Not authenticated");
      const key = ["coupons", user.id];
      const updates = () => queryClient.getQueryState(key)?.dataUpdateCount ?? 0;
      const before = updates();
      return loadWallet(
        user.id,
        async () => loadCouponLedgerBalances(await couponVault<DecryptedCoupon[]>({ action: "list" })),
        (late) => {
          // An edit cancels this query and writes its own copy; the phone copy that
          // arrives afterwards must not land on top of that edit.
          if (signal.aborted) return false;
          // Only over the copy from the phone, never over a later edit.
          if (updates() > before + 1) return false;
          queryClient.setQueryData(key, late);
          return true;
        },
      );
    },
    // The copy on the phone answers when there is no connection, so the query
    // must run then too instead of waiting for one.
    networkMode: "always",
    select: useCallback((wallet: DecryptedCoupon[]) => projectWallet(wallet, pending), [pending]),
    enabled: !!user,
    staleTime: COUPONS_STALE_TIME,
  });
}

/** The real id once a coupon added offline has been saved, else the route's own. */
function savedIdentifier(identifier: string | number | undefined) {
  const temporary = typeof identifier === "string" && identifier.startsWith("cpn_pending_")
    ? -Number(identifier.slice("cpn_pending_".length))
    : Number(identifier);
  const real = currentCouponId(temporary);
  return temporary < 0 && real > 0 ? real : identifier;
}

export function useCoupon(routeIdentifier: string | number | undefined) {
  const { user } = useAuth();
  // Read first: a finished sync re-renders this screen under the real id.
  const pending = usePendingOps();
  const couponIdentifier = savedIdentifier(routeIdentifier);
  const publicId = typeof couponIdentifier === "string" && couponIdentifier.startsWith("cpn_")
    ? couponIdentifier
    : undefined;
  const legacyId = publicId === undefined && couponIdentifier !== undefined
    ? Number(couponIdentifier)
    : undefined;
  const hasValidIdentifier = publicId !== undefined
    || (Number.isSafeInteger(legacyId) && legacyId !== 0);

  const queryClient = useQueryClient();
  const matches = (c: DecryptedCoupon) => (publicId !== undefined ? c.public_id === publicId : c.id === legacyId);
  // Added without a connection: it exists only on this phone.
  const isNew = pending.some((op) => op.kind === "create"
    && (publicId !== undefined ? temporaryPublicId(op.couponId) === publicId : op.couponId === legacyId));

  // The wallet list holds the same decrypted row the vault's "get" returns, so
  // a coupon opened from the list starts from it instead of asking the vault
  // to decrypt it again. It counts as fresh for as long as the list does; a
  // coupon that is not in the list (a deep link, a trashed one) still fetches.
  const fromWallet = () => {
    if (!user || !hasValidIdentifier) return undefined;
    const coupons = queryClient.getQueryData<DecryptedCoupon[]>(["coupons", user.id]);
    // A coupon added offline is built from the ops that decide whether it
    // exists, and its usage is applied once, in `select` below. Building it
    // from every op counted the usage here and again there, and the clamp in
    // `applyOp` then showed it as fully spent.
    return (isNew ? projectWallet([], pendingStructureOps(pending)) : coupons)?.find(matches);
  };

  return useQuery({
    queryKey: couponDetailKey(couponIdentifier, user?.id),
    queryFn: async () => {
      if (!user || !hasValidIdentifier) throw new Error("Invalid request");

      try {
        const coupon = await couponVault<DecryptedCoupon>({ action: "get", id: legacyId, publicId });
        return (await loadCouponLedgerBalances([coupon]))[0];
      } catch (error) {
        const saved = isNetworkFailure(error)
          ? fromWallet() ?? (await loadOfflineCoupons(user.id))?.find(matches)
          : undefined;
        if (saved) return saved;
        throw error;
      }
    },
    networkMode: "always",
    select: useCallback(
      (coupon: DecryptedCoupon) => projectCouponDetail(coupon, pending),
      [pending]
    ),
    enabled: !!user && hasValidIdentifier && !isNew && !(legacyId !== undefined && legacyId < 0) && !publicId?.startsWith("cpn_pending_"),
    initialData: fromWallet,
    initialDataUpdatedAt: () =>
      user ? queryClient.getQueryState(["coupons", user.id])?.dataUpdatedAt : undefined,
    staleTime: COUPONS_STALE_TIME,
  });
}

/**
 * Marks one coupon's detail query stale, whichever id its route used. The
 * detail is keyed by the route's identifier — usually the public `cpn_` id —
 * so invalidating `["coupon", numericId]` alone never reached it.
 */
export function invalidateCouponDetail(
  queryClient: ReturnType<typeof useQueryClient>,
  couponId: number
) {
  return queryClient.invalidateQueries({
    queryKey: ["coupon"],
    predicate: (query) =>
      query.queryKey[1] === couponId ||
      (query.state.data as DecryptedCoupon | undefined)?.id === couponId,
  });
}

/**
 * Company names the app already knows about: the admin `companies` table plus the
 * distinct companies on the user's own coupons, read straight out of the query
 * cache so this stays synchronous.
 */
function knownCompanyNames(
  queryClient: ReturnType<typeof useQueryClient>,
  userId: number | undefined
): string[] {
  if (userId === undefined) return knownCompanyNamesFrom([queryClient.getQueryData<{ name?: string | null }[]>(["companies"]), []]);
  // Exactly this account's lists. The `["coupons"]` prefix also matched every
  // other account cached on the device.
  return knownCompanyNamesFrom(
    [queryClient.getQueryData<{ name?: string | null }[]>(["companies"])],
    [queryClient.getQueryData<DecryptedCoupon[]>(["coupons", userId]),
     queryClient.getQueryData<DecryptedCoupon[]>(["coupons", "deleted", userId])]
  );
}

/**
 * Snaps a company name onto the spelling already in use, so a differently-cased
 * detection ("BUYME" out of the AI parser) cannot open a second company card next
 * to the existing one — the dashboard groups by exact name.
 */
function canonicalCompany(
  company: string | null | undefined,
  queryClient: ReturnType<typeof useQueryClient>,
  userId: number | undefined
): string | null | undefined {
  const detected = company?.trim();
  if (!detected) return company;
  return matchCompanyName(detected, knownCompanyNames(queryClient, userId)) || detected;
}

export function useAddCoupon() {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    networkMode: "always",
    mutationFn: async (newCoupon: Partial<DecryptedCoupon>) => {
      if (!user) throw new Error("Not authenticated");

      const expiration = newCoupon.expiration ? expirationDay(newCoupon.expiration) : null;

      const couponToInsert = {
        ...(newCoupon as any),
        user_id: user.id,
        company: canonicalCompany(newCoupon.company, queryClient, user.id),
        expiration,
        date_added: new Date().toISOString(),
        used_value: newCoupon.used_value || 0,
        status: newCoupon.status || "פעיל",
        // The column defaults to true, and since 20260831080000 the database
        // rejects an auto-updating coupon from anyone but the maintainer — so
        // a caller that did not ask for it (bulk import, the onboarding coupon)
        // had every insert fail. Only the add form opts in, explicitly.
        auto_update: newCoupon.auto_update ?? false,
      };

      delete (couponToInsert as Partial<DecryptedCoupon>).ledger_used_value;
      const id = temporaryCouponId();
      const sent = await sendOrKeep(user.id, {
        kind: "create", key: makeUsageImportKey("create"), couponId: id, company: String(couponToInsert.company ?? ""), coupon: couponToInsert,
      });
      if (sent?.coupon) return sent.coupon;
      return { ...couponToInsert, id, public_id: temporaryPublicId(id), pending_sync: true } as DecryptedCoupon;
    },
    onSuccess: async (created) => {
      if (created.pending_sync) return;
      logActivity("add_coupon_submit", {
        couponId: (created as any)?.id ?? null,
      });
      // A wallet fetch that started before this insert can land after it and put the
      // old list back without the new coupon, which reads as if the save was lost.
      await queryClient.cancelQueries({ queryKey: ["coupons", user?.id], exact: true });
      // The vault returns the stored, decrypted row, so the cache can take it
      // as is — no need to fetch the whole wallet again.
      const coupon = { ...created, is_shared_with_me: false };
      // With no wallet loaded yet there is nothing to patch, and a one-coupon
      // list would hide the rest, so fetch it instead.
      if (queryClient.getQueryData(["coupons", user?.id])) {
        writeCouponToCache(queryClient, user?.id, coupon);
      } else {
        queryClient.invalidateQueries({ queryKey: ["coupons", user?.id] });
      }
    },
    onError: (error: any) => {
      notify.error("שגיאה בהוספת הקופון", error.message);
    },
  });
}

export function useUpdateCoupon() {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    networkMode: "always",
    mutationFn: async ({ id, updates }: { id: number; updates: Partial<DecryptedCoupon> }) => {
      if (!user) throw new Error("Not authenticated");

      const normalizedUpdates: Record<string, unknown> = { ...updates };
      delete normalizedUpdates.ledger_used_value;

      if (updates.company !== undefined) {
        normalizedUpdates.company = canonicalCompany(updates.company, queryClient, user.id);
      }
      if (updates.expiration !== undefined) {
        normalizedUpdates.expiration = updates.expiration ? expirationDay(updates.expiration) : null;
      }

      const known = knownCoupon(queryClient, user.id, id);
      const sent = await sendOrKeep(user.id, {
        kind: "update", key: makeUsageImportKey("update"), couponId: id, company: known?.company ?? "", updates: normalizedUpdates,
      });
      if (sent?.coupon) return sent.coupon;
      return { ...known, ...normalizedUpdates, id, pending_sync: true } as DecryptedCoupon;
    },
    onMutate: async ({ id, updates }) => {
      // The detail is keyed by whichever identifier the route carried (usually
      // the public `cpn_` id), so it is matched on the coupon it holds.
      const detailFilter = {
        queryKey: ["coupon"],
        predicate: (query: { queryKey: readonly unknown[]; state: { data: unknown } }) =>
          query.queryKey[1] === id || (query.state.data as DecryptedCoupon | undefined)?.id === id,
      };
      await Promise.all([
        queryClient.cancelQueries({ queryKey: ["coupons", user?.id], exact: true }),
        queryClient.cancelQueries(detailFilter),
      ]);

      const previousCoupons = queryClient.getQueryData<DecryptedCoupon[]>(["coupons", user?.id]);
      const previousDetails = queryClient.getQueriesData<DecryptedCoupon>(detailFilter);

      if (previousCoupons) {
        queryClient.setQueryData<DecryptedCoupon[]>(
          ["coupons", user?.id],
          previousCoupons.map((c) => (c.id === id ? { ...c, ...updates } : c))
        );
      }
      queryClient.setQueriesData<DecryptedCoupon>(detailFilter, (current) =>
        current ? { ...current, ...updates } : current
      );

      return { previousCoupons, previousDetails };
    },
    onError: (error: any, { id }, context) => {
      if (context?.previousCoupons) {
        queryClient.setQueryData(["coupons", user?.id], context.previousCoupons);
      }
      context?.previousDetails.forEach(([key, data]) => queryClient.setQueryData(key, data));
      // The server state is unknown after a failure, so resync from it.
      queryClient.invalidateQueries({ queryKey: ["coupons", user?.id] });
      invalidateCouponDetail(queryClient, id);
      notify.error("שגיאה בעדכון הקופון", error.message);
    },
    onSuccess: (updated, { id, updates }, context) => {
      if (updated.pending_sync) {
        // Only queued, not saved. The cache goes back to what the server has and
        // the waiting edit is laid on by the projection, so an edit the server
        // later refuses disappears from the screen instead of staying there as
        // if it had been saved. Other rows are left as they are: the list may
        // have changed since this edit started.
        const previousRow = context?.previousCoupons?.find((c) => c.id === id);
        if (previousRow) {
          queryClient.setQueryData<DecryptedCoupon[]>(["coupons", user?.id], (current) =>
            current ? restoreCouponRow(current, id, previousRow) : current
          );
        }
        context?.previousDetails.forEach(([key, data]) => queryClient.setQueryData(key, data));
        return;
      }
      // Replace the optimistic copy with what the vault actually stored.
      writeCouponToCache(queryClient, user?.id, updated);
      // Refresh read-only ledger metadata after the write, without making a
      // successful edit look failed if the separate read is unavailable.
      queryClient.invalidateQueries({ queryKey: ["coupons", user?.id] });
      invalidateCouponDetail(queryClient, id);
      // Which fields changed, never their values — an edit to a code must not
      // put the code in the activity log.
      logActivity("edit_coupon_submit", {
        couponId: id,
        metadata: { fields: Object.keys(updates).join(",") },
      });
    },
  });
}

/**
 * Coupons the user moved to the trash. Kept for 30 days, then the
 * purge_soft_deleted_coupons() cron job hard-deletes them.
 */
export function useDeletedCoupons() {
  const { user } = useAuth();

  return useQuery({
    queryKey: ["coupons", "deleted", user?.id],
    queryFn: async () => {
      if (!user) throw new Error("Not authenticated");
      return couponVault<DecryptedCoupon[]>({ action: "list_deleted" });
    },
    enabled: !!user,
  });
}

/** How long a soft-deleted coupon survives before the nightly purge. */
export const TRASH_RETENTION_DAYS = 30;

// Soft delete: the coupon moves to "recently deleted" and drops out of every
// list. Undo restores it; the trash screen restores it later.
export function useDeleteCoupon() {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    networkMode: "always",
    mutationFn: async (id: number) => {
      if (!user) throw new Error("Not authenticated");
      await sendOrKeep(user.id, {
        kind: "delete", key: makeUsageImportKey("delete"), couponId: id, company: knownCoupon(queryClient, user.id, id)?.company ?? "",
      });
      return true;
    },
    // The coupon leaves the wallet at once; a failure puts it back.
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: ["coupons", user?.id], exact: true });
      const previousCoupons = queryClient.getQueryData<DecryptedCoupon[]>(["coupons", user?.id]);
      if (previousCoupons) {
        queryClient.setQueryData<DecryptedCoupon[]>(
          ["coupons", user?.id],
          previousCoupons.filter((c) => c.id !== id)
        );
      }
      return { previousCoupons };
    },
    onSuccess: (_result, id) => {
      logActivity("delete_coupon", { couponId: id });
    },
    onError: (error: any, _id, context) => {
      if (context?.previousCoupons) {
        queryClient.setQueryData(["coupons", user?.id], context.previousCoupons);
      }
      notify.error("שגיאה במחיקת הקופון", error.message);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["coupons"] });
    },
  });
}

/** Pull coupons back out of the trash. */
export function useRestoreCoupons() {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    networkMode: "always",
    mutationFn: async (ids: number[]) => {
      if (!user) throw new Error("Not authenticated");
      if (!ids.length) return 0;
      // A coupon added offline is restored under the temporary id its row was
      // created with, but its queued delete is keyed by the real id once the
      // create has gone through. Resolving first is what lets the undo find it.
      const resolved = ids.map(currentCouponId);
      // Undoing a delete that never left the phone only takes it off the queue.
      const undone = await cancelPendingDeletes(user.id, resolved);
      const deleted = resolved.filter((id) => !undone.includes(id));
      if (!deleted.length) return undone.length;
      const result = await couponVault<{ ids: number[] }>({ action: "restore", ids: deleted });
      // A delete that was already sent stays queued on purpose; now that the
      // server has the restore, keeping it would hide the coupon again.
      await dropPendingDeletes(user.id, deleted);
      return result.ids.length + undone.length;
    },
    onSuccess: (count) => {
      logActivity("restore_coupon", { metadata: { count } });
      queryClient.invalidateQueries({ queryKey: ["coupons"] });
    },
    onError: (error: any) => {
      notify.error("שגיאה בשחזור הקופון", error.message);
    },
  });
}

/** Permanently remove coupons that are already in the trash. */
export function usePermanentDeleteCoupons() {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    // A hard delete is irreversible, so it must not sit paused while the phone has no
    // connection: the rows would already be gone from the screen and the delete would
    // either be lost or fire much later. Attempting it offline fails at once, the rows
    // come back, and the user is told why.
    networkMode: "always",
    mutationFn: async (ids: number[]) => {
      if (!user) throw new Error("Not authenticated");
      if (!ids.length) return 0;
      const result = await couponVault<{ ids: number[] }>({ action: "hard_delete", ids });
      return result.ids.length;
    },
    // The rows leave the trash list at once; a failure puts them back.
    onMutate: async (ids) => {
      const key = ["coupons", "deleted", user?.id];
      await queryClient.cancelQueries({ queryKey: key, exact: true });
      const previousDeleted = queryClient.getQueryData<DecryptedCoupon[]>(key);
      if (previousDeleted) {
        const removed = new Set(ids);
        queryClient.setQueryData<DecryptedCoupon[]>(key, previousDeleted.filter((c) => !removed.has(c.id)));
      }
      return { previousDeleted };
    },
    onSuccess: (count) => {
      logActivity("purge_coupon", { metadata: { count } });
    },
    onError: (error: any, _ids, context) => {
      if (context?.previousDeleted) {
        queryClient.setQueryData(["coupons", "deleted", user?.id], context.previousDeleted);
      }
      if (isNetworkFailure(error)) {
        notify.error("המחיקה לא בוצעה", "אין חיבור לאינטרנט. נסו שוב כשהחיבור חוזר.");
        return;
      }
      notify.error("שגיאה במחיקה לצמיתות", error.message);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["coupons", "deleted"] });
    },
  });
}
