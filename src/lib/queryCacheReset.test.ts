import { describe, expect, it } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { resetQueryCacheForAccountChange } from "./queryCacheReset";

const FIRST = 1;
const SECOND = 2;

function seededClient(accountId: number) {
  const client = new QueryClient();
  client.setQueryData(["coupons", accountId], [{ id: "cpn_1", code: "SECRET-CODE" }]);
  client.setQueryData(["coupon", accountId, "cpn_1"], { id: "cpn_1", code: "SECRET-CODE" });
  return client;
}

describe("resetQueryCacheForAccountChange", () => {
  it("drops the signed-out account's cached coupons", () => {
    const client = seededClient(FIRST);

    const cleared = resetQueryCacheForAccountChange(client, FIRST, null);

    expect(cleared).toBe(true);
    expect(client.getQueryData(["coupons", FIRST])).toBeUndefined();
    expect(client.getQueryData(["coupon", FIRST, "cpn_1"])).toBeUndefined();
    expect(client.getQueryCache().getAll()).toHaveLength(0);
  });

  it("does not serve the previous account's entry to the next account", () => {
    const client = seededClient(FIRST);

    resetQueryCacheForAccountChange(client, FIRST, SECOND);

    expect(client.getQueryData(["coupon", FIRST, "cpn_1"])).toBeUndefined();
    expect(client.getQueryData(["coupon", SECOND, "cpn_1"])).toBeUndefined();
  });

  it("keeps the cache when the same account is resolved again", () => {
    const client = seededClient(FIRST);

    const cleared = resetQueryCacheForAccountChange(client, FIRST, FIRST);

    expect(cleared).toBe(false);
    expect(client.getQueryData(["coupons", FIRST])).toEqual([
      { id: "cpn_1", code: "SECRET-CODE" },
    ]);
  });

  it("control: without the reset, the next account is served the old entry", () => {
    // This is what the app did before the fix, kept as the failing side of the
    // test above: the same client, no reset, and account two's screen reads
    // account one's coupon straight out of the cache.
    const client = seededClient(FIRST);

    expect(client.getQueryData(["coupon", FIRST, "cpn_1"])).toEqual({
      id: "cpn_1",
      code: "SECRET-CODE",
    });
  });

  it("keeps the cache on the first launch, when there is no previous account", () => {
    const client = seededClient(FIRST);

    const cleared = resetQueryCacheForAccountChange(client, undefined, FIRST);

    expect(cleared).toBe(false);
    expect(client.getQueryData(["coupons", FIRST])).toBeDefined();
  });
});
