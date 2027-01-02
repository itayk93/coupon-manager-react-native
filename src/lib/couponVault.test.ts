import { beforeEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({
  invoke: vi.fn(),
  refresh: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: { invoke: server.invoke },
    auth: { refreshSession: server.refresh, signOut: server.signOut },
  },
}));

vi.mock("@/lib/connection", () => ({
  isNetworkFailure: () => false,
  NoAnswerError: class NoAnswerError extends Error {},
}));

import { couponVault } from "@/lib/couponVault";

const httpError = (status: number, message = "refused") => Object.assign(new Error(message), { context: { status } });

beforeEach(() => {
  server.invoke.mockReset();
  server.refresh.mockReset().mockResolvedValue({ data: { session: { access_token: "new" } }, error: null });
  server.signOut.mockReset();
});

describe("a refusal is not a stale session", () => {
  it("does not refresh or retry when the vault answers 403, and shows the true error", async () => {
    server.invoke.mockResolvedValue({ data: null, error: httpError(403, "FORBIDDEN") });

    await expect(couponVault({ action: "list" })).rejects.toThrow("FORBIDDEN");

    expect(server.invoke).toHaveBeenCalledTimes(1);
    expect(server.refresh).not.toHaveBeenCalled();
    expect(server.signOut).not.toHaveBeenCalled();
  });

  it("still refreshes once and retries when the token is stale", async () => {
    server.invoke
      .mockResolvedValueOnce({ data: null, error: httpError(401, "UNAUTHENTICATED") })
      .mockResolvedValueOnce({ data: { data: [{ id: 1 }] }, error: null });

    await expect(couponVault({ action: "list" })).resolves.toEqual([{ id: 1 }]);
    expect(server.refresh).toHaveBeenCalledTimes(1);
    expect(server.invoke).toHaveBeenCalledTimes(2);
  });
});
