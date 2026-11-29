import { describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { createWidgetWalletRefresh } from "./widgetWalletRefresh";

describe("widget wallet refresh", () => {
  it("invalidates the exact current-account wallet even inside the freshness window", async () => {
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    const wallet = createWidgetWalletRefresh(client, 7);
    await wallet.refresh();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["coupons", 7], exact: true });
  });
  it("coalesces simultaneous alerts and permits a later refresh", async () => {
    const client = new QueryClient();
    let done!: () => void;
    const invalidate = vi.spyOn(client, "invalidateQueries").mockImplementationOnce(() => new Promise<void>(r => { done = r; }));
    const wallet = createWidgetWalletRefresh(client, 7);
    const first = wallet.refresh();
    expect(wallet.refresh()).toBe(first);
    await Promise.resolve();
    expect(invalidate).toHaveBeenCalledTimes(1);
    done(); await first;
    await wallet.refresh();
    expect(invalidate).toHaveBeenCalledTimes(2);
  });
  it("refreshes again if another mutation notification arrives during a fetch", async () => {
    const client = new QueryClient();
    let done!: () => void;
    const invalidate = vi.spyOn(client, "invalidateQueries").mockImplementationOnce(() => new Promise<void>(r => { done = r; }));
    const wallet = createWidgetWalletRefresh(client, 7);
    const first = wallet.refresh(); await Promise.resolve();
    wallet.refresh(); done(); await first;
    expect(invalidate).toHaveBeenCalledTimes(2);
  });
  it("does not start a queued or later fetch after account cleanup", async () => {
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    const wallet = createWidgetWalletRefresh(client, 7);
    const pending = wallet.refresh(); wallet.stop();
    await pending; await wallet.refresh();
    expect(invalidate).not.toHaveBeenCalled();
  });
  it("keeps other account wallet caches untouched", async () => {
    const client = new QueryClient();
    client.setQueryData(["coupons", 8], [{ id: 99 }]);
    await createWidgetWalletRefresh(client, 7).refresh();
    expect(client.getQueryState(["coupons", 8])?.isInvalidated).toBe(false);
  });
});
