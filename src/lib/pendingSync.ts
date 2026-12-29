import { supabase } from "@/integrations/supabase/client";
import { couponVault } from "@/lib/couponVault";
import { NoAnswerError, isNetworkFailure, isOffline, withDeadline } from "@/lib/connection";
import {
  addPendingOp, currentCouponId, finishPendingOp, getPendingOps, isWaiting, MAX_AGE_MS, openPendingOps, patchPendingOp, pendingOpsOwner,
  type OpDraft, type PendingOp,
} from "@/lib/pendingOps";
import type { DecryptedCoupon } from "@/types/coupon";

/** Longer than a slow connection needs, shorter than a queue at the till. */
const SEND_TIMEOUT_MS = 12_000;
/** Fails this many times with an error a retry could fix, and it is reported instead
 *  of retried. A timeout, a 429 or a 5xx never counts here. */
const MAX_ATTEMPTS = 10;

export type UsageResult = { newUsed: number; fullyUsed: boolean };
export type OpResult = { usage?: UsageResult; coupon?: DecryptedCoupon };

/** What supabase, PostgREST and the vault put on a failure. */
type ServerFailure = { code?: string; message?: string; status?: number; context?: { status?: number } };

/** One reader for the error shapes a failed call comes back in. */
function failureOf(error: unknown): ServerFailure {
  return (error && typeof error === "object" ? error : {}) as ServerFailure;
}

/** A database refusal, or a request that never arrived, in one shape. */
async function rpc(name: string, args: Record<string, unknown>): Promise<unknown> {
  const { data, error, status } = await (supabase.rpc as any)(name, args);
  if (!error) return data;
  // supabase-js keeps the HTTP status on the response rather than on the error, so a
  // refusal used to look exactly like a retryable failure and was retried ten times.
  const failure = failureOf(error);
  if (status && failure.status === undefined) failure.status = status;
  if (isAuthFailure(error)) {
    // Without a connection the client could not renew the session and asked
    // anonymously. That is a missing network, not a signed-out person.
    const { error: sessionError } = await supabase.auth.getSession();
    if (isNetworkFailure(sessionError)) throw new NoAnswerError();
  }
  throw error;
}

function statusOf(error: unknown): number | undefined {
  const { context, status } = failureOf(error);
  return context?.status ?? status;
}

function isAuthFailure(error: unknown): boolean {
  const code = String(failureOf(error).code ?? "");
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
  const code = String(failureOf(error).code ?? "");
  const status = statusOf(error);
  // P0001 is a plpgsql RAISE EXCEPTION, which is how the RPCs say "insufficient
  // balance" or "not yours"; 22xxx is a data exception. Neither improves on a retry.
  return code === "P0001" || code.startsWith("22") || code === "42501" || code.startsWith("23") || (status !== undefined && [400, 403, 404, 409, 410].includes(status));
}

/** The vault cannot recognise a repeated "create", so look before repeating. */
async function findCreated(op: OpDraft & { kind: "create" }): Promise<DecryptedCoupon | undefined> {
  // Without a code there is nothing to recognise it by: the match below would take
  // any coupon of the same company, value and day, and the new coupon's purchases
  // would land on that older one.
  if (!String(op.coupon.code ?? "").trim()) return undefined;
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
async function sendOrKeepNow(userId: number, draft: OpDraft): Promise<OpResult | null> {
  await openPendingOps(userId);
  const op = { ...draft, couponId: currentCouponId(draft.couponId) } as OpDraft;
  const mustWait = (op.couponId < 0 && op.kind !== "create") || isWaiting(op.couponId);
  if (!mustWait && !(await isOffline())) {
    try {
      return await withDeadline(sendOp(op), SEND_TIMEOUT_MS);
    } catch (error) {
      // A server that is busy or briefly unavailable has not refused the action:
      // throwing here threw the person's purchase away.
      if (!isNetworkFailure(error) && !isTransient(error)) throw error;
      op.maybeSent = true;
    }
  }
  await addPendingOp(userId, op);
  wake?.();
  return null;
}

/** One send per coupon at a time, in the order the person did them. */
const sending = new Map<number, Promise<unknown>>();

export function sendOrKeep(userId: number, draft: OpDraft): Promise<OpResult | null> {
  const id = currentCouponId(draft.couponId);
  // A second action on the same coupon waits for the first, so a slow first send
  // cannot land after a fast second one.
  const queued = (sending.get(id) ?? Promise.resolve()).catch(() => {}).then(() => sendOrKeepNow(userId, draft));
  sending.set(id, queued);
  void queued.catch(() => {}).finally(() => { if (sending.get(id) === queued) sending.delete(id); });
  return queued;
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
      // Checked here too, not only when the queue opens: an app left running for a
      // month never opens it again.
      if (Date.now() - Date.parse(op.at) > MAX_AGE_MS) {
        await fail(userId, op, { message: "EXPIRED" });
        changed = true;
        continue;
      }
      if (op.couponId < 0 && op.kind !== "create") {
        // Its create would have run first, blocked this coupon, or given it a real id.
        // Sending it now would point the server at a coupon that does not exist.
        await patchPendingOp(userId, op.key, { failed: "NO_COUPON" });
        changed = true;
        continue;
      }
      // On disk first: if the app dies mid-request, the next run knows to look. Every
      // op is marked, not only a create: an undo must not treat a delete that is
      // already on its way as one that never left the phone.
      if (!op.maybeSent) await patchPendingOp(userId, op.key, { maybeSent: true });
      // A cancel queued ahead of that patch has already left the queue. One queued
      // behind it sees maybeSent and is refused, so it does not win.
      if (!getPendingOps().some((item) => item.key === op.key)) continue;
      const result = await withDeadline(sendOp(op), SEND_TIMEOUT_MS);
      const sent = op;
      await finishPendingOp(userId, op.key, op.kind === "create" ? result.coupon?.id : undefined, () => onSent(sent, result));
      changed = true;
    } catch (error) {
      if (isAuthFailure(error)) return changed;
      if (isNetworkFailure(error)) {
        // Our own deadline fired while the phone is online: the request never came
        // back, so skip this coupon instead of ending the pass. Otherwise nothing
        // behind a stuck coupon is ever sent.
        if (!(error instanceof NoAnswerError) || (await isOffline())) return changed;
        blocked.add(op.couponId);
        continue;
      }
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
  const reason = String(failureOf(error).message || "UNKNOWN").slice(0, 200);
  await patchPendingOp(userId, op.key, { failed: reason });
  if (op.kind !== "create") return;
  // Nothing can happen to a coupon that was never created.
  for (const later of getPendingOps()) {
    if (later.couponId === op.couponId && !later.failed) await patchPendingOp(userId, later.key, { failed: reason });
  }
}
