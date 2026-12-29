import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => new Map<string, string>());
const invoke = vi.hoisted(() => vi.fn());
const session = vi.hoisted(() => ({ userId: "auth-a" as string | null }));

vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: async (key: string) => store.get(key) ?? null,
    setItem: async (key: string, value: string) => { store.set(key, value); },
    removeItem: async (key: string) => { store.delete(key); },
    multiSet: async (pairs: [string, string][]) => { for (const [k, v] of pairs) store.set(k, v); },
    multiRemove: async (keys: string[]) => { for (const k of keys) store.delete(k); },
  },
}));
vi.mock("expo-crypto", () => ({ randomUUID: () => "install-id" }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: session.userId ? { user: { id: session.userId } } : null } }) },
    functions: { invoke },
  },
}));

let claim: typeof import("./referralClaim");
const fresh = () => store.set("referral:pending", JSON.stringify({ code: "ELIOR", savedAt: Date.now() }));

beforeEach(async () => {
  store.clear();
  session.userId = "auth-a";
  invoke.mockReset().mockResolvedValue({ data: { status: "claimed" }, error: null });
  vi.resetModules();
  claim = await import("./referralClaim");
});

describe("claiming a referral", () => {
  it("drops a link tapped by an account that has already claimed", async () => {
    store.set("referral:claimed", "claimed");
    store.set("referral:claimed_by", "auth-a");
    fresh();
    await claim.claimPendingReferral();
    expect(invoke).not.toHaveBeenCalled();
    expect(store.has("referral:pending")).toBe(false);
  });

  it("lets the next account on the phone claim a marker left behind by another", async () => {
    store.set("referral:claimed", "claimed");
    store.set("referral:claimed_by", "auth-a");
    session.userId = "auth-b";
    fresh();
    await claim.claimPendingReferral();
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(store.get("referral:claimed_by")).toBe("auth-b");
    expect(store.has("referral:pending")).toBe(false);
  });

  it("spends the code when the server refuses it", async () => {
    fresh();
    invoke.mockResolvedValueOnce({ data: null, error: { context: { status: 422 } } });
    await claim.claimPendingReferral();
    expect(store.has("referral:pending")).toBe(false);
    expect(store.get("referral:claimed")).toBe("rejected");
  });

  it("keeps the code when the request never got an answer", async () => {
    fresh();
    invoke.mockResolvedValueOnce({ data: null, error: { name: "FunctionsFetchError", message: "failed" } });
    await claim.claimPendingReferral();
    expect(store.has("referral:pending")).toBe(true);
    expect(store.has("referral:claimed")).toBe(false);
  });

  it("clears both markers on sign-out so the next account starts clean", async () => {
    store.set("referral:claimed", "claimed");
    store.set("referral:claimed_by", "auth-a");
    await claim.resetReferralClaim();
    expect(store.has("referral:claimed")).toBe(false);
    expect(store.has("referral:claimed_by")).toBe(false);
  });
});
