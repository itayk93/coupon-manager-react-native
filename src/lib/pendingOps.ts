import AsyncStorage from "@react-native-async-storage/async-storage";
import type { DecryptedCoupon } from "@/types/coupon";
import { couponUsedValue } from "@/lib/couponTotals";

/**
 * What the person did while there was no connection, kept on the phone until
 * the server has it.
 *
 * The wallet from the server is never edited to include these. It stays as the
 * server sent it, and `projectWallet` lays the waiting actions on top when a
 * screen reads it, so nothing is ever counted twice.
 */

export type UsageDetails = {
  details?: string;
  placeName?: string;
  placeAddress?: string;
  latitude?: number | null;
  longitude?: number | null;
  timestamp?: string | null;
};

type OpBody =
  | { kind: "usage"; amount: number; usage: UsageDetails }
  | { kind: "update"; updates: Record<string, unknown> }
  | { kind: "delete" }
  | { kind: "tags"; names: string[] }
  | { kind: "create"; coupon: Record<string, unknown> };

export type PendingOp = OpBody & {
  /** Also the server's idempotency key for a usage, so a replay records once. */
  key: string;
  /** When the person did it, not when it reached the server. */
  at: string;
  /** Negative while the coupon itself is still waiting to be created. */
  couponId: number;
  company: string;
  /** An attempt went out without an answer, so the server may already have it. */
  maybeSent?: boolean;
  attempts?: number;
  /** The server refused it. Kept until the person has seen it. */
  failed?: string;
};

export type OpDraft = OpBody & Omit<PendingOp, "kind" | "at">;

const KEY_PREFIX = "offline:pending:v1:";

/**
 * Ceiling on the queue. When it is full a new action is refused out loud: these
 * are the only copy of what the person did, so trimming one to make room for
 * another would lose a purchase without telling anyone.
 */
export const MAX_PENDING_BYTES = 128 * 1024;

/** Past this an action is not sent by itself any more, only reported. */
export const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

const NONE: PendingOp[] = [];
let owner: number | null = null;
/** The user whose queue could not be read, so nothing may be written over it. */
let unreadableFor: number | null = null;
let ops: PendingOp[] = NONE;
let loading: Promise<void> = Promise.resolve();
let writes: Promise<unknown> = Promise.resolve();
const listeners = new Set<() => void>();

const storageKey = (userId: number) => `${KEY_PREFIX}${userId}`;

export function subscribePendingOps(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function getPendingOps(): PendingOp[] {
  return ops;
}

/** Whose queue is open right now. */
export function pendingOpsOwner(): number | null {
  return owner;
}

function publish(next: PendingOp[]) {
  ops = next.length ? next : NONE;
  listeners.forEach((listener) => listener());
}

/** Reads the signed-in person's queue from the phone. Safe to call repeatedly. */
export function openPendingOps(userId: number | null): Promise<void> {
  if (owner === userId) return loading;
  owner = userId;
  publish(NONE);
  if (userId === null) return (loading = Promise.resolve());
  loading = (async () => {
    let stored: PendingOp[] = [];
    let unreadable = false;
    try {
      const raw = await AsyncStorage.getItem(storageKey(userId));
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) stored = parsed;
    } catch {
      unreadable = true;
    }
    if (owner !== userId) return;
    if (unreadable) {
      // An unreadable queue is NOT an empty one: writing over it would erase every
      // action the person took while offline. The queue stays closed, so nothing can
      // be written, and the next open tries to read it again.
      unreadableFor = userId;
      owner = null;
      publish(NONE);
      return;
    }
    unreadableFor = null;
    // Expiry has to travel with the coupon: a create that will never be sent leaves
    // everything waiting on its temporary id pointing at a coupon that does not exist.
    const expired = stored.filter((op) => !op.failed && Date.now() - Date.parse(op.at) > MAX_AGE_MS);
    if (!expired.length) {
      publish(stored);
      return;
    }
    const expiredKeys = new Set(expired.map((op) => op.key));
    const lostCoupons = new Set(expired.filter((op) => op.kind === "create").map((op) => op.couponId));
    publish(stored.map((op) =>
      !op.failed && (expiredKeys.has(op.key) || lostCoupons.has(op.couponId)) ? { ...op, failed: "EXPIRED" } : op));
  })();
  return loading;
}

/** One change at a time, on disk before it shows on screen. */
function change(userId: number, edit: (current: PendingOp[]) => PendingOp[], beforeShow?: () => void): Promise<void> {
  const run = writes.catch(() => {}).then(async () => {
    await loading;
    if (unreadableFor === userId) throw new Error("לא ניתן לקרוא את הפעולות השמורות במכשיר. נסו שוב.");
    // A sync that outlived a sign-out must not write into the next account.
    if (owner !== userId) throw new Error("החשבון השתנה");
    const next = edit(ops);
    if (next === ops) return;
    const payload = JSON.stringify(next);
    if (next.length > ops.length && new TextEncoder().encode(payload).length > MAX_PENDING_BYTES) {
      throw new Error("יש יותר מדי פעולות שממתינות לחיבור. יש להתחבר לאינטרנט ולנסות שוב.");
    }
    if (next.length) await AsyncStorage.setItem(storageKey(userId), payload);
    else await AsyncStorage.removeItem(storageKey(userId));
    beforeShow?.();
    if (owner === userId) publish(next);
  });
  writes = run;
  return run;
}

export function addPendingOp(userId: number, draft: OpDraft): Promise<void> {
  const op = { ...draft, at: new Date().toISOString() } as PendingOp;
  return change(userId, (current) => (current.some((item) => item.key === op.key) ? current : [...current, op]));
}

export function patchPendingOp(userId: number, key: string, patch: Partial<Pick<PendingOp, "maybeSent" | "attempts" | "failed">>): Promise<void> {
  return change(userId, (current) => current.map((op) => (op.key === key ? { ...op, ...patch } : op)));
}

/**
 * Takes a finished action out. When it created a coupon, whatever is waiting
 * for that coupon moves from its temporary id to the real one in the same write.
 * `beforeShow` puts the result in the wallet, so the balance does not jump back
 * between the action leaving the queue and the server's copy arriving.
 */
export function finishPendingOp(userId: number, key: string, realCouponId?: number, beforeShow?: () => void): Promise<void> {
  return change(userId, (current) => {
    const done = current.find((op) => op.key === key);
    if (!done) return current;
    if (realCouponId !== undefined) realIds.set(done.couponId, realCouponId);
    return current
      .filter((op) => op.key !== key)
      .map((op) => (realCouponId !== undefined && op.couponId === done.couponId ? { ...op, couponId: realCouponId } : op));
  }, beforeShow);
}

/** Undo of a delete that has not been sent. True when there was one. */
export async function cancelPendingDeletes(userId: number, couponIds: number[]): Promise<number[]> {
  const cancelled: number[] = [];
  await change(userId, (current) => {
    const kept = current.filter((op) => {
      const undo = op.kind === "delete" && !op.maybeSent && couponIds.includes(op.couponId);
      if (undo) cancelled.push(op.couponId);
      return !undo;
    });
    return cancelled.length ? kept : current;
  });
  return cancelled;
}

/**
 * The server already has the restore, so a delete still queued for these ids
 * would hide the coupon again on the next sync. `cancelPendingDeletes` leaves
 * an op that may have been sent on purpose: undoing it on the phone alone
 * cannot take it back from the server. Once the restore has landed there, that
 * reasoning reverses and the op is what would undo it.
 */
export async function dropPendingDeletes(userId: number, couponIds: number[]): Promise<void> {
  await change(userId, (current) => {
    const kept = current.filter(
      (op) => !(op.kind === "delete" && !op.failed && couponIds.includes(op.couponId))
    );
    return kept.length === current.length ? current : kept;
  });
}

/** Called on sign-out: a queued coupon holds its code. */
export async function clearPendingOps(userId: number): Promise<void> {
  if (owner === userId) await openPendingOps(null);
  // Awaited whatever the owner is: a write already on its way would otherwise land
  // on disk after the remove and leave the queue behind on a signed-out phone.
  await writes.catch(() => {});
  await AsyncStorage.removeItem(storageKey(userId));
}

// A screen opened on a coupon before it was synced still holds the temporary id.
const realIds = new Map<number, number>();
export function currentCouponId(id: number): number {
  return realIds.get(id) ?? id;
}

let lastTemporaryId = 0;
export function temporaryCouponId(): number {
  lastTemporaryId = Math.max(lastTemporaryId + 1, Date.now());
  return -lastTemporaryId;
}

export const temporaryPublicId = (id: number) => `cpn_pending_${-id}`;

/** Anything still waiting to be sent for this coupon; order matters per coupon. */
export function isWaiting(couponId: number): boolean {
  return ops.some((op) => op.couponId === couponId && !op.failed);
}

export function applyOp(coupons: DecryptedCoupon[], op: OpDraft): DecryptedCoupon[] {
  const edit = (patch: (coupon: DecryptedCoupon) => Partial<DecryptedCoupon>) =>
    coupons.map((coupon) => (coupon.id === op.couponId ? { ...coupon, ...patch(coupon) } : coupon));
  switch (op.kind) {
    case "usage":
      return edit((coupon) => {
        const value = coupon.value ?? 0;
        // Agorot, not floats: 0.7 + 0.1 is 0.7999999999999999, so a coupon whose
        // balance was spent to the last agora never showed as used.
        const used = Math.min(value, Math.round((couponUsedValue(coupon) + op.amount) * 100) / 100);
        return { used_value: used, ledger_used_value: used, status: used >= value ? "נוצל" : coupon.status };
      });
    case "update":
      return edit(() => op.updates as Partial<DecryptedCoupon>);
    case "delete":
      return coupons.filter((coupon) => coupon.id !== op.couponId);
    case "create":
      return coupons.some((coupon) => coupon.id === op.couponId)
        ? coupons
        : [{
            description: null, expiration: null, cvv: null, card_exp: null,
            buyme_coupon_url: null, strauss_coupon_url: null, xgiftcard_coupon_url: null, xtra_coupon_url: null,
            ...op.coupon,
            id: op.couponId, public_id: temporaryPublicId(op.couponId), is_shared_with_me: false,
          } as unknown as DecryptedCoupon, ...coupons];
    default:
      return coupons;
  }
}

/** The wallet as the person left it: the server's copy plus what is waiting. */
export function projectWallet(coupons: DecryptedCoupon[], pending: PendingOp[]): DecryptedCoupon[] {
  return pending.reduce((wallet, op) => (op.failed ? wallet : applyOp(wallet, op)), coupons);
}

/**
 * create and delete decide whether a coupon exists at all; every other kind
 * changes one that already does. A screen that applies both groups must apply
 * each exactly once: laying a queued usage on a wallet that already had it
 * counted it twice, and the clamp inside `applyOp` turned a half-spent coupon
 * into a fully spent one.
 */
export function pendingStructureOps(pending: PendingOp[]): PendingOp[] {
  return pending.filter((op) => op.kind === "create" || op.kind === "delete");
}

export function pendingValueOps(pending: PendingOp[]): PendingOp[] {
  return pending.filter((op) => op.kind !== "create" && op.kind !== "delete");
}

/**
 * One coupon's detail row: the row the wallet holds, with the waiting actions
 * laid on once. A coupon added offline is built from `pendingStructureOps`
 * before this, so its queued usage lands here and only here.
 */
export function projectCouponDetail(coupon: DecryptedCoupon, pending: PendingOp[]): DecryptedCoupon {
  return projectWallet([coupon], pendingValueOps(pending))[0] ?? coupon;
}
