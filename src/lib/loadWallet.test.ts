import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DecryptedCoupon } from "@/types/coupon";

const store = vi.hoisted(() => new Map<string, string>());
const net = vi.hoisted(() => ({ online: true }));
vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: async (key: string) => store.get(key) ?? null,
    setItem: async (key: string, value: string) => { store.set(key, value); },
    removeItem: async (key: string) => { store.delete(key); },
  },
}));
vi.mock("@react-native-community/netinfo", () => ({ default: { fetch: async () => ({ isConnected: net.online }) } }));

import { loadWallet } from "./loadWallet";
import { clearOfflineCoupons, getOfflineWalletStatus, loadOfflineCoupons, saveOfflineCoupons } from "./offlineCoupons";

const coupons = (code: string) => [{ id: 1, code, value: 10, status: "פעיל" }] as DecryptedCoupon[];
const codeOf = (list: DecryptedCoupon[] | null) => list?.[0]?.code;

beforeEach(async () => {
  vi.useFakeTimers();
  store.clear();
  net.online = true;
  await saveOfflineCoupons(7, coupons("saved"));
});
afterEach(() => vi.useRealTimers());

describe("opening the wallet", () => {
  it("opens the phone's copy at once without a connection", async () => {
    net.online = false;
    const fetchWallet = vi.fn();
    expect(codeOf(await loadWallet(7, fetchWallet, vi.fn()))).toBe("saved");
    expect(fetchWallet).not.toHaveBeenCalled();
    expect(getOfflineWalletStatus().usingCache).toBe(true);
  });

  it("uses the server when it answers", async () => {
    expect(codeOf(await loadWallet(7, async () => coupons("live"), vi.fn()))).toBe("live");
  });

  it("falls back when the request fails, and fails when nothing was saved", async () => {
    const failing = async () => { throw new TypeError("Network request failed"); };
    expect(codeOf(await loadWallet(7, failing, vi.fn()))).toBe("saved");
    await expect(loadWallet(8, failing, vi.fn())).rejects.toThrow("Network request failed");
  });

  it("stops waiting after four seconds and takes the late answer", async () => {
    let answer!: (list: DecryptedCoupon[]) => void;
    const onLate = vi.fn(() => true);
    const opened = loadWallet(7, () => new Promise((resolve) => { answer = resolve; }), onLate);
    await vi.advanceTimersByTimeAsync(4000);
    expect(codeOf(await opened)).toBe("saved");
    answer(coupons("live"));
    await vi.advanceTimersByTimeAsync(0);
    expect(onLate).toHaveBeenCalledWith(coupons("live"));
    expect(codeOf(await loadOfflineCoupons(7))).toBe("live");
  });

  it("does not write the wallet back after a sign-out", async () => {
    let answer!: (list: DecryptedCoupon[]) => void;
    const onLate = vi.fn(() => true);
    const opened = loadWallet(7, () => new Promise((resolve) => { answer = resolve; }), onLate);
    await vi.advanceTimersByTimeAsync(4000);
    await opened;
    await clearOfflineCoupons();
    answer(coupons("live"));
    await vi.advanceTimersByTimeAsync(0);
    expect(onLate).not.toHaveBeenCalled();
    expect(store.size).toBe(0);
  });
});
