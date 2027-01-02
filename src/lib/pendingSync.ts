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
 *  must not spend the retry budget that exists for genuinely broken sends.
 *
 *  Only the statuses a gateway uses while the request is in doubt belong here. A
 *  500 from the function itself is a broken send: it has to use up attempts, or one
 *  poisoned action blocks everything behind it on that coupon for 30 days. */
const RETRYABLE_STATUS = [429, 502, 503, 504];

function isTransient(error: unknown): boolean {
  const status = statusOf(error);
  return status !== undefined && RETRYABLE_STATUS.includes(status);
}

/** Refused for what it is, so sending it again cannot help. */
function isRefusal(error: unknown): boolean {
  const code = String(failureOf(error).code ?? "");
  const status = statusOf(error);
  // P0001 is a plpgsql RAISE EXCEPTION, which is how the RPCs say "insufficient
  // balance" or "not yours"; 22xxx is a data exception. Neither improves on a retry.
  return code === "P0001" || code.startsWith("22") || code === "42501" || code.startsWith("23") || (status !== undefined && [400, 403, 404, 409, 410].includes(status));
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
    case "create":
      // The op key travels with the create and the server keeps it unique per user,
      // so a retry after a lost answer gets the coupon it already made. Looking the
      // coupon up by its fields instead used to adopt a different coupon that
      // happened to share them (the same code added twice on purpose), and the
      // queued usages were then charged to that one.
      return { coupon: await couponVault<DecryptedCoupon>({ action: "create", coupon: op.coupon, idempotencyKey: op.key }) };
  }
}

/**
 * Whether the server already recorded a usage under this key.
 *
 * A waiting usage is laid over the server's wallet on every render, so one the server already holds
 * reads as spent twice: a wallet at 50 used with the same 50 still queued shows 100 and "נוצל" until
 * a replay succeeds. coupon_usage_imports is not readable by the client, so this asks the one
 * question the server answers - does this caller have that key - and nothing else.
 *
 * Anything other than a clear yes or no is "unknown": offline, a timeout, an error, an unexpected
 * body. Unknown leaves the op where it is, because the queue is the only copy of what the person did
 * and dropping it on a guess would lose a purchase. The replay is idempotent, so sending an unknown
 * op again is safe; dropping a real one is not.
 */
async function serverHasUsageKey(key: string): Promise<boolean | null> {
  try {
    const data = await withDeadline(rpc("coupon_usage_import_exists", { p_import_key: key }), SEND_TIMEOUT_MS);
    return data === true ? true : data === false ? false : null;
  } catch {
    return null;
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
let runningFor: number | null = null;

/**
 * Sends everything that is waiting, oldest first. True when something changed.
 *
 * `email` guards against sending one person's actions with another's session.
 * A run belongs to one account: a second account that asks while another run is
 * in flight gets its own run after it, never the other account's promise.
 */
export function syncPendingOps(
  userId: number,
  email: string,
  onSent: (op: PendingOp, result: OpResult) => void,
): Promise<boolean> {
  if (running && runningFor === userId) return running;
  const previous = running;
  const promise = (previous ? previous.catch(() => false) : Promise.resolve(false))
    .then(() => {
      runningFor = userId;
      return run(userId, email, onSent);
    })
    .finally(() => {
      if (running === promise) {
        running = null;
        runningFor = null;
      }
    });
  running = promise;
  return promise;
}

async function accountChanged(email: string): Promise<boolean> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.email?.toLowerCase() !== email.toLowerCase();
}

async function run(userId: number, email: string, onSent: (op: PendingOp, result: OpResult) => void): Promise<boolean> {
  await openPendingOps(userId);
  const next = (blocked: Set<number>) => pendingOpsOwner() !== userId ? undefined : getPendingOps().find((op) => !op.failed && !blocked.has(op.couponId));
  if (!next(new Set()) || (await isOffline())) return false;
  if (await accountChanged(email)) return false;

  let changed = false;
  const blocked = new Set<number>();
  for (let op = next(blocked); op; op = next(blocked)) {
    // A coupon that was never created cannot be used or edited. The create can be
    // gone because it expired out of the queue, or because the app died between
    // failing it and failing what depended on it.
    const orphan = op.kind !== "create" && op.couponId < 0
      && !getPendingOps().some((item) => item.kind === "create" && item.couponId === op.couponId && !item.failed);
    if (orphan) {
      await fail(userId, op, new Error("COUPON_NEVER_CREATED"));
      changed = true;
      continue;
    }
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
      // A usage kept after an unanswered send may already be on the server. Ask before laying it
      // over the wallet again: if the server has the key, the action is done and the op leaves the
      // queue here instead of being sent a second time.
      if (op.maybeSent && op.kind === "usage" && op.couponId > 0) {
        if ((await serverHasUsageKey(op.key)) === true) {
          await finishPendingOp(userId, op.key);
          changed = true;
          continue;
        }
      }
      // On disk first: if the app dies mid-request, the next run knows to look. Every
      // op is marked, not only a create: an undo must not treat a delete that is
      // already on its way as one that never left the phone.
      if (!op.maybeSent) await patchPendingOp(userId, op.key, { maybeSent: true });
      // A cancel queued ahead of that patch has already left the queue. One queued
      // behind it sees maybeSent and is refused, so it does not win.
      if (!getPendingOps().some((item) => item.key === op.key)) continue;
      // The queue belongs to one account, and a flush can outlive the session that started it:
      // another person signing in mid-pass must not have the first person's actions sent with
      // their session, and must not have them marked failed either.
      if (await accountChanged(email)) return changed;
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
