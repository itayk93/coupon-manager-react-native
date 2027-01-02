import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DecryptedCoupon } from "@/types/coupon";

const store = vi.hoisted(() => new Map<string, string>());
const disk = vi.hoisted(() => ({ failReads: false }));
const net = vi.hoisted(() => ({ online: true }));
const server = vi.hoisted(() => ({ vault: vi.fn(), rpc: vi.fn(), session: { email: "a@example.com" } as { email: string } | null, sessionError: null as unknown }));

vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: async (key: string) => {
      if (disk.failReads) throw new Error("disk unavailable");
      return store.get(key) ?? null;
    },
    setItem: async (key: string, value: string) => { store.set(key, value); },
    removeItem: async (key: string) => { store.delete(key); },
  },
}));
vi.mock("@react-native-community/netinfo", () => ({
  default: { fetch: async () => ({ isConnected: net.online, isInternetReachable: net.online }) },
}));
vi.mock("@/lib/couponVault", () => ({ couponVault: server.vault }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: server.rpc,
    auth: { getSession: async () => ({ data: { session: server.session ? { user: server.session } : null }, error: server.sessionError }) },
  },
}));

const USER = 7;
const EMAIL = "a@example.com";
const dropped = () => new TypeError("Network request failed");
const usage = (key: string, amount = 30, couponId = 1) => ({ kind: "usage" as const, key, couponId, company: "BuyMe", amount, usage: {} });
const wallet = (over: Partial<DecryptedCoupon> = {}) =>
  [{ id: 1, company: "BuyMe", code: "A", value: 100, used_value: 20, ledger_used_value: 20, status: "פעיל", ...over }] as DecryptedCoupon[];

let ops: typeof import("./pendingOps");
let sync: typeof import("./pendingSync");
const flush = (onSent = vi.fn()) => sync.syncPendingOps(USER, EMAIL, onSent);
const sends = () => server.rpc.mock.calls.filter((call) => call[0] === "record_coupon_usage");
const asks = () => server.rpc.mock.calls.filter((call) => call[0] === "coupon_usage_import_exists");
/** The server answers the reconcile question with `known`, everything else as a normal usage. */
const answering = (known: boolean) =>
  server.rpc.mockImplementation(async (name: string) =>
    name === "coupon_usage_import_exists"
      ? { data: known, error: null }
      : { data: [{ new_used: 50, fully_used: false }], error: null });

/** The app was closed and opened again: memory is gone, the phone's disk is not. */
async function restart() {
  vi.resetModules();
  ops = await import("./pendingOps");
  sync = await import("./pendingSync");
  await ops.openPendingOps(USER);
}

beforeEach(async () => {
  store.clear();
  disk.failReads = false;
  net.online = true;
  server.session = { email: EMAIL };
  server.sessionError = null;
  server.vault.mockReset().mockResolvedValue({ id: 50 });
  server.rpc.mockReset().mockResolvedValue({ data: [{ new_used: 50, fully_used: false }], error: null });
  await restart();
});

describe("actions without a connection", () => {
  it("sends straight away when there is one", async () => {
    expect(await sync.sendOrKeep(USER, usage("usage-key-1"))).toEqual({ usage: { newUsed: 50, fullyUsed: false } });
    expect(ops.getPendingOps()).toEqual([]);
  });

  it("keeps an action the gateway answered with a 502, and replays it under the same key", async () => {
    server.rpc.mockRejectedValueOnce(Object.assign(new Error("bad gateway"), { status: 502 }));
    expect(await sync.sendOrKeep(USER, usage("usage-key-502"))).toBeNull();
    expect(ops.getPendingOps()).toMatchObject([{ key: "usage-key-502", maybeSent: true }]);

    expect(await flush()).toBe(true);
    expect(server.rpc.mock.calls[1][1].p_import_key).toBe("usage-key-502");
  });

  it("does not keep a refusal, and gives it back at once", async () => {
    server.rpc.mockRejectedValueOnce(Object.assign(new Error("nope"), { code: "P0001" }));
    await expect(sync.sendOrKeep(USER, usage("usage-key-refused"))).rejects.toThrow("nope");
    expect(ops.getPendingOps()).toEqual([]);
  });

  it("keeps the action, survives a restart, and sends it once with its own key and time", async () => {
    net.online = false;
    expect(await sync.sendOrKeep(USER, usage("usage-key-1"))).toBeNull();
    expect(server.rpc).not.toHaveBeenCalled();

    await restart();
    const [kept] = ops.getPendingOps();
    expect(ops.projectWallet(wallet(), ops.getPendingOps())[0].used_value).toBe(50);
    expect(await flush()).toBe(false);

    net.online = true;
    expect(await flush()).toBe(true);
    expect(await flush()).toBe(false);
    expect(server.rpc).toHaveBeenCalledTimes(1);
    expect(server.rpc.mock.calls[0][1]).toMatchObject({ p_import_key: "usage-key-1", p_used_amount: 30, p_timestamp: kept.at });
    expect(store.size).toBe(0);
  });

  it("repeats an unanswered request under the same key", async () => {
    server.rpc.mockResolvedValueOnce({ data: null, error: { message: "TypeError: Network request failed", code: "" } });
    expect(await sync.sendOrKeep(USER, usage("usage-key-1"))).toBeNull();
    await flush();
    expect(server.rpc.mock.calls.filter((call) => call[0] === "record_coupon_usage").map((call) => call[1].p_import_key))
      .toEqual(["usage-key-1", "usage-key-1"]);
  });

  it("gives a refusal back at once instead of keeping it", async () => {
    server.rpc.mockResolvedValueOnce({ data: null, error: { message: "COUPON_NOT_FOUND", code: "42501" } });
    await expect(sync.sendOrKeep(USER, usage("usage-key-1"))).rejects.toMatchObject({ message: "COUPON_NOT_FOUND" });
    expect(ops.getPendingOps()).toEqual([]);
  });

  it("treats a session that could not be renewed offline as a missing network", async () => {
    server.rpc.mockResolvedValueOnce({ data: null, error: { message: "NOT_AUTHENTICATED", code: "28000" } });
    server.sessionError = { name: "AuthRetryableFetchError", message: "x" };
    expect(await sync.sendOrKeep(USER, usage("usage-key-1"))).toBeNull();
    expect(ops.getPendingOps()).toHaveLength(1);
  });

  it("keeps the order for one coupon, even once the connection is back", async () => {
    net.online = false;
    await sync.sendOrKeep(USER, usage("usage-key-1", 10));
    net.online = true;
    expect(await sync.sendOrKeep(USER, usage("usage-key-2", 20))).toBeNull();
    await flush();
    expect(server.rpc.mock.calls.map((call) => call[1].p_used_amount)).toEqual([10, 20]);
  });
});

describe("a coupon added without a connection", () => {
  const create = (id: number) => ({ kind: "create" as const, key: "create-key", couponId: id, company: "BuyMe", coupon: { company: "BuyMe", code: "NEW", value: 100, date_added: "2026-12-23T08:00:00.000Z" } });

  it("shows in the wallet, and its usage follows it to the real id", async () => {
    net.online = false;
    const id = ops.temporaryCouponId();
    await sync.sendOrKeep(USER, create(id));
    await sync.sendOrKeep(USER, usage("usage-key-1", 40, id));
    expect(ops.projectWallet([], ops.getPendingOps())).toMatchObject([{ id, code: "NEW", used_value: 40 }]);

    net.online = true;
    await flush();
    expect(server.vault).toHaveBeenCalledTimes(1);
    expect(server.rpc.mock.calls[0][1].p_coupon_id).toBe(50);
    expect(ops.currentCouponId(id)).toBe(50);
  });

  it("is not added twice when the first answer was lost: the retry carries the same key", async () => {
    server.vault.mockRejectedValueOnce(dropped());
    expect(await sync.sendOrKeep(USER, create(ops.temporaryCouponId()))).toBeNull();
    await flush();
    // The server keeps the key unique per user and answers with the coupon it
    // already made. The retry used to list the wallet and compare the fields
    // instead, which adopted a different coupon that happened to match.
    const creates = server.vault.mock.calls.map(([body]) => body).filter((body) => body.action === "create");
    expect(creates).toHaveLength(2);
    expect(creates[0].idempotencyKey).toBe("create-key");
    expect(creates[1].idempotencyKey).toBe("create-key");
  });

  it("checks for it after the app died in the middle of sending", async () => {
    net.online = false;
    await sync.sendOrKeep(USER, create(ops.temporaryCouponId()));
    net.online = true;
    server.vault.mockRejectedValueOnce(dropped());
    await flush();
    await restart();
    expect(ops.getPendingOps()[0].maybeSent).toBe(true);
  });
});

describe("an action whose coupon was never created", () => {
  it("is reported instead of being sent with a temporary id", async () => {
    net.online = false;
    await sync.sendOrKeep(USER, usage("usage-key-orphan", 10, -5));
    net.online = true;
    await flush();
    expect(server.rpc).not.toHaveBeenCalled();
    expect(ops.getPendingOps()[0].failed).toBe("COUPON_NEVER_CREATED");
  });
});

describe("the queue itself", () => {
  it("reports a refused action and carries on with the rest", async () => {
    net.online = false;
    await sync.sendOrKeep(USER, usage("usage-key-1", 10, 1));
    await sync.sendOrKeep(USER, usage("usage-key-2", 10, 2));
    net.online = true;
    server.rpc.mockResolvedValueOnce({ data: null, error: { message: "COUPON_NOT_FOUND", code: "42501" } });
    await flush();
    expect(ops.getPendingOps()).toMatchObject([{ key: "usage-key-1", failed: "COUPON_NOT_FOUND" }]);
    expect(ops.projectWallet(wallet(), ops.getPendingOps())[0].used_value).toBe(20);
  });

  it("stops at a dropped connection without losing anything", async () => {
    net.online = false;
    await sync.sendOrKeep(USER, usage("usage-key-1"));
    net.online = true;
    server.rpc.mockResolvedValueOnce({ data: null, error: { message: "TypeError: Network request failed", code: "" } });
    await flush();
    expect(ops.getPendingOps()).toMatchObject([{ key: "usage-key-1" }]);
    expect(ops.getPendingOps()[0].failed).toBeUndefined();
  });

  it("never sends with another person's session", async () => {
    net.online = false;
    await sync.sendOrKeep(USER, usage("usage-key-1"));
    net.online = true;
    server.session = { email: "b@example.com" };
    expect(await flush()).toBe(false);
    expect(server.rpc).not.toHaveBeenCalled();
    await ops.openPendingOps(8);
    expect(ops.getPendingOps()).toEqual([]);
  });

  it("undoes a delete that was not sent", async () => {
    net.online = false;
    await sync.sendOrKeep(USER, { kind: "delete", key: "delete-key", couponId: 1, company: "" });
    expect(ops.projectWallet(wallet(), ops.getPendingOps())).toEqual([]);
    expect(await ops.cancelPendingDeletes(USER, [1])).toEqual([1]);
    expect(ops.projectWallet(wallet(), ops.getPendingOps())).toHaveLength(1);
  });

  it("refuses a new action when full instead of dropping an old one", async () => {
    net.online = false;
    const big = (key: string) => ({ ...usage(key), usage: { details: "א".repeat(20_000) } });
    for (const key of ["key-1", "key-2", "key-3"]) await sync.sendOrKeep(USER, big(key));
    await expect(sync.sendOrKeep(USER, big("key-4"))).rejects.toThrow("יותר מדי פעולות");
    expect(ops.getPendingOps().map((op) => op.key)).toEqual(["key-1", "key-2", "key-3"]);
    expect(new TextEncoder().encode([...store.values()][0]).length).toBeLessThanOrEqual(ops.MAX_PENDING_BYTES);
  });

  it("does not send an action older than 30 days, and says so", async () => {
    store.set("offline:pending:v1:7", JSON.stringify([{ ...usage("usage-key-1"), at: "2026-01-01T00:00:00.000Z" }]));
    await restart();
    await flush();
    expect(server.rpc).not.toHaveBeenCalled();
    expect(ops.getPendingOps()[0].failed).toBe("EXPIRED");
  });

  it("leaves nothing on the phone after sign-out", async () => {
    net.online = false;
    await sync.sendOrKeep(USER, usage("usage-key-1"));
    await ops.clearPendingOps(USER);
    expect(store.size).toBe(0);
    expect(ops.getPendingOps()).toEqual([]);
  });
});

describe("an unreadable queue", () => {
  it("is never overwritten by a new action", async () => {
    store.set(`offline:pending:v1:${USER}`, JSON.stringify([usage("kept-1")]));
    disk.failReads = true;
    await restart();
    await expect(ops.addPendingOp(USER, usage("new-1"))).rejects.toThrow();
    expect(JSON.parse(store.get(`offline:pending:v1:${USER}`) as string).map((op: { key: string }) => op.key)).toEqual(["kept-1"]);
    // The next open reads it again, and the queued action is still there.
    disk.failReads = false;
    await restart();
    expect(ops.getPendingOps().map((op) => op.key)).toEqual(["kept-1"]);
  });
});

describe("a flush that outlives its session", () => {
  it("stops sending the moment another account is signed in, and fails nothing", async () => {
    net.online = false;
    await sync.sendOrKeep(USER, usage("usage-key-a", 30, 1));
    await sync.sendOrKeep(USER, usage("usage-key-b", 10, 2));
    net.online = true;
    server.rpc.mockImplementation(async () => {
      server.session = { email: "someone-else@example.com" };
      return { data: [{ new_used: 50, fully_used: false }], error: null };
    });

    await flush();

    expect(server.rpc).toHaveBeenCalledTimes(1);
    expect(ops.getPendingOps().map((op) => op.key)).toEqual(["usage-key-b"]);
    expect(ops.getPendingOps()[0].failed).toBeFalsy();
  });
});

describe("undoing a queued delete", () => {
  it("finds the delete after the temporary id became the real one", async () => {
    net.online = false;
    await sync.sendOrKeep(USER, { kind: "create", key: "create-1", couponId: -1, company: "BuyMe", coupon: { company: "BuyMe", value: 100 } });
    await sync.sendOrKeep(USER, { kind: "delete", key: "del-1", couponId: -1, company: "BuyMe" });
    // The create went through while the delete was still waiting, so the queue
    // now holds the real id.
    await ops.finishPendingOp(USER, "create-1", 42);
    expect(ops.getPendingOps().map((op) => [op.kind, op.couponId])).toEqual([["delete", 42]]);

    // The screen still holds the temporary id the row was created with.
    expect(await ops.cancelPendingDeletes(USER, [-1])).toEqual([]);
    expect(ops.getPendingOps()).toHaveLength(1);

    // Resolving it first, which is what the restore now does, finds the delete.
    expect(await ops.cancelPendingDeletes(USER, [ops.currentCouponId(-1)])).toEqual([42]);
    expect(ops.getPendingOps()).toEqual([]);
  });

  it("drops a delete that was already sent, once the server has the restore", async () => {
    server.vault.mockRejectedValueOnce(Object.assign(new Error("bad gateway"), { status: 502 }));
    await sync.sendOrKeep(USER, { kind: "delete", key: "del-2", couponId: 7, company: "BuyMe" });
    expect(ops.getPendingOps()).toMatchObject([{ kind: "delete", maybeSent: true }]);

    // Left alone on purpose: the phone alone cannot take it back from the server.
    expect(await ops.cancelPendingDeletes(USER, [7])).toEqual([]);
    expect(ops.getPendingOps()).toHaveLength(1);

    await ops.dropPendingDeletes(USER, [7]);
    expect(ops.getPendingOps()).toEqual([]);
  });
});

describe("a usage that may already be on the server", () => {
  /** A send that went out and never answered: the op stays queued with maybeSent. */
  const lostSend = async (key = "usage-key-lost") => {
    server.rpc.mockResolvedValueOnce({ data: null, error: { message: "TypeError: Network request failed", code: "" } });
    expect(await sync.sendOrKeep(USER, usage(key, 30))).toBeNull();
    expect(ops.getPendingOps()).toMatchObject([{ key, maybeSent: true }]);
  };

  it("lays it over a wallet that already has it, which is the bug it is here to stop", async () => {
    await lostSend();
    // The wallet was refetched and the server's copy already includes the 30.
    expect(ops.projectWallet(wallet({ used_value: 50 }), ops.getPendingOps())[0].used_value).toBe(80);
  });

  it("drops it once the server says it has the key, without sending it again", async () => {
    await lostSend();
    answering(true);

    expect(await flush()).toBe(true);

    expect(asks()).toHaveLength(1);
    expect(sends()).toHaveLength(1); // the lost one only
    expect(ops.getPendingOps()).toEqual([]);
    expect(ops.projectWallet(wallet({ used_value: 50 }), ops.getPendingOps())[0].used_value).toBe(50);
  });

  it("sends it again when the server does not have the key", async () => {
    await lostSend();
    answering(false);

    expect(await flush()).toBe(true);

    expect(asks()).toHaveLength(1);
    expect(sends()).toHaveLength(2);
    expect(ops.getPendingOps()).toEqual([]);
  });

  it("keeps it when the answer never arrives, rather than guessing either way", async () => {
    await lostSend();
    server.rpc.mockImplementation(async () => { throw new TypeError("Network request failed"); });

    await flush();

    expect(asks()).toHaveLength(1);
    expect(ops.getPendingOps()).toMatchObject([{ key: "usage-key-lost", maybeSent: true }]);
  });
});
