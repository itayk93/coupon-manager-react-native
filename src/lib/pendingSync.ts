import { supabase } from "@/integrations/supabase/client";
import { couponVault } from "@/lib/couponVault";
import { NoAnswerError, isNetworkFailure, isOffline, withDeadline } from "@/lib/connection";
import {
  addPendingOp, currentCouponId, finishPendingOp, getPendingOps, isWaiting, openPendingOps, patchPendingOp, pendingOpsOwner,
  type OpDraft, type PendingOp,
} from "@/lib/pendingOps";
import type { DecryptedCoupon } from "@/types/coupon";

/** Longer than a slow connection needs, shorter than a queue at the till. */
const SEND_TIMEOUT_MS = 12_000;
/** An action the server keeps failing on stops blocking and is reported. */
const MAX_ATTEMPTS = 10;

export type UsageResult = { newUsed: number; fullyUsed: boolean };
export type OpResult = { usage?: UsageResult; coupon?: DecryptedCoupon };

/** A database refusal, or a request that never arrived, in one shape. */
async function rpc(name: string, args: Record<string, unknown>): Promise<unknown> {
  const { data, error, status } = await (supabase.rpc as any)(name, args);
  if (!error) return data;
  // supabase-js keeps the HTTP status on the response rather than on the error, so a
  // refusal used to look exactly like a retryable failure and was retried ten times.
  if (status && (error as any).status === undefined) (error as any).status = status;
  if (isAuthFailure(error)) {
    // Without a connection the client could not renew the session and asked
    // anonymously. That is a missing network, not a signed-out person.
    const { error: sessionError } = await supabase.auth.getSession();
    if (isNetworkFailure(sessionError)) throw new NoAnswerError();
  }
  throw error;
}

function statusOf(error: unknown): number | undefined {
  return (error as any)?.context?.status ?? (error as any)?.status;
}

function isAuthFailure(error: unknown): boolean {
  const code = String((error as any)?.code ?? "");
  return code === "28000" || code.startsWith("PGRST30") || statusOf(error) === 401;
}

/** The server is up but busy or briefly unavailable: a retry can still work, so it
 *  must not spend the retry budget that exists for genuinely broken sends. */
function isTransient(error: unknown): boolean {
  const status = statusOf(error);
  return status === 429 || (status !== undefined && status >= 500 && status < 600);
}

/** Refused for what it is, so sending it again cannot help. */
function isRefusal(error: unknown): boolean {
  const code = String((error as any)?.code ?? "");
  const status = statusOf(error);
  // P0001 is a plpgsql RAISE EXCEPTION, which is how the RPCs say "insufficient
  // balance" or "not yours"; 22xxx is a data exception. Neither improves on a retry.
  return code === "P0001" || code.startsWith("22") || code === "42501" || code.startsWith("23") || (status !== undefined && [400, 403, 404, 409, 410].includes(status));
}

/** The vault cannot recognise a repeated "create", so look before repeating. */
async function findCreated(op: OpDraft & { kind: "create" }): Promise<DecryptedCoupon | undefined> {
  const wallet = await couponVault<DecryptedCoupon[]>({ action: "list" });
  const day = (value: unknown) => String(value ?? "").slice(0, 10);
  return wallet.find((coupon) =>
    !coupon.is_shared_with_me && coupon.code === op.coupon.code && coupon.company === op.coupon.company
    && Number(coupon.value) === Number(op.coupon.value) && day(coupon.date_added) === day(op.coupon.date_added));
}

export async function sendOp(op: OpDraft & { at?: string }): Promise<OpResult> {
  switch (op.kind) {
    case "usage": {
      const data = await rpc("record_coupon_usage", {
        p_coupon_id: op.couponId,
        p_used_amount: op.amount,
        p_details: op.usage.details ?? null,
        p_place_name: op.usage.placeName ?? null,
        p_place_address: op.usage.placeAddress ?? null,
        p_latitude: op.usage.latitude ?? null,
        p_longitude: op.usage.longitude ?? null,
        // A purchase made without signal belongs to the moment it was made.
        p_timestamp: op.usage.timestamp ?? op.at ?? null,
        p_import_key: op.key,
      });
      const row = (Array.isArray(data) ? data[0] : data) as { new_used?: number; fully_used?: boolean } | null;
      return { usage: { newUsed: Number(row?.new_used ?? 0), fullyUsed: Boolean(row?.fully_used) } };
    }
    case "update":
      return { coupon: await couponVault<DecryptedCoupon>({ action: "update", id: op.couponId, updates: op.updates }) };
    case "delete":
      await couponVault({ action: "soft_delete", ids: [op.couponId] });
      return {};
    case "tags":
      await rpc("set_coupon_tags", { p_coupon_id: op.couponId, p_names: op.names });
      return {};
    case "create": {
      const existing = op.maybeSent ? await findCreated(op) : undefined;
      // The op key travels with the create, so a retry after a lost answer gets the
      // coupon the server already made instead of a second one.
      return { coupon: existing ?? await couponVault<DecryptedCoupon>({ action: "create", coupon: op.coupon, idempotencyKey: op.key }) };
    }
  }
}

let wake: (() => void) | null = null;
/** The mounted app registers how to start a sync. */
export function onSyncRequested(run: () => void): () => void {
  wake = run;
  return () => { if (wake === run) wake = null; };
}

/**
 * Sends the action now, or keeps it on the phone when there is no connection.
 * Resolves to null when it was kept. A refusal from the server still throws.
 */
export async function sendOrKeep(userId: number, draft: OpDraft): Promise<OpResult | null> {
  await openPendingOps(userId);
  const op = { ...draft, couponId: currentCouponId(draft.couponId) } as OpDraft;
  const mustWait = (op.couponId < 0 && op.kind !== "create") || isWaiting(op.couponId);
  if (!mustWait && !(await isOffline())) {
    try {
      return await withDeadline(sendOp(op), SEND_TIMEOUT_MS);
    } catch (error) {
      if (!isNetworkFailure(error)) throw error;
      op.maybeSent = true;
    }
  }
  await addPendingOp(userId, op);
  wake?.();
  return null;
}

let running: Promise<boolean> | null = null;

/**
 * Sends everything that is waiting, oldest first. True when something changed.
 *
 * `email` guards against sending one person's actions with another's session.
 */
export function syncPendingOps(
  userId: number,
  email: string,
  onSent: (op: PendingOp, result: OpResult) => void,
): Promise<boolean> {
  running ??= run(userId, email, onSent).finally(() => { running = null; });
  return running;
}

async function run(userId: number, email: string, onSent: (op: PendingOp, result: OpResult) => void): Promise<boolean> {
  await openPendingOps(userId);
  const next = (blocked: Set<number>) => pendingOpsOwner() !== userId ? undefined : getPendingOps().find((op) => !op.failed && !blocked.has(op.couponId));
  if (!next(new Set()) || (await isOffline())) return false;
  const { data } = await supabase.auth.getSession();
  if (data.session?.user.email?.toLowerCase() !== email.toLowerCase()) return false;

  let changed = false;
  const blocked = new Set<number>();
  for (let op = next(blocked); op; op = next(blocked)) {
    try {
      // On disk first: if the app dies mid-request, the next run knows to look. Every
      // op is marked, not only a create: an undo must not treat a delete that is
      // already on its way as one that never left the phone.
      if (!op.maybeSent) await patchPendingOp(userId, op.key, { maybeSent: true });
      // A cancel that landed while that patch was in flight still wins.
      if (!getPendingOps().some((item) => item.key === op.key)) continue;
      const result = await withDeadline(sendOp(op), SEND_TIMEOUT_MS);
      const sent = op;
      await finishPendingOp(userId, op.key, op.kind === "create" ? result.coupon?.id : undefined, () => onSent(sent, result));
      changed = true;
    } catch (error) {
      if (isNetworkFailure(error) || isAuthFailure(error)) return changed;
      const attempts = (op.attempts ?? 0) + 1;
      if (isRefusal(error)) {
        await fail(userId, op, error);
        changed = true;
      } else if (isTransient(error)) {
        // A busy or briefly unavailable server must not use up the attempts that
        // exist for a send that is actually broken.
        blocked.add(op.couponId);
      } else if (attempts >= MAX_ATTEMPTS) {
        await fail(userId, op, error);
        changed = true;
      } else {
        await patchPendingOp(userId, op.key, { attempts });
        blocked.add(op.couponId);
      }
    }
  }
  return changed;
}

async function fail(userId: number, op: PendingOp, error: unknown) {
  const reason = String((error as any)?.message || "UNKNOWN").slice(0, 200);
  await patchPendingOp(userId, op.key, { failed: reason });
  if (op.kind !== "create") return;
  // Nothing can happen to a coupon that was never created.
  for (const later of getPendingOps()) {
    if (later.couponId === op.couponId && !later.failed) await patchPendingOp(userId, later.key, { failed: reason });
  }
}
