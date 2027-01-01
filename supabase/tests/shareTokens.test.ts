import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { withoutShareTokens } from "../functions/_shared/shareTokens.ts";

const handler = fs.readFileSync(
  path.resolve(__dirname, "../functions/_shared/couponVaultHandler.ts"),
  "utf8",
);

describe("share tokens for a delegated read actor", () => {
  const rows = [
    { id: 1, share_token: "8f14e45f-ceea-467f-a1c5-1f0f8a1e9b77", status: "pending", coupon: { id: 9 } },
    { id: 2, share_token: null, status: "accepted", coupon: { id: 10 } },
  ];

  it("keeps the owner's own tokens, which the share screen shows and revokes", () => {
    expect(withoutShareTokens(rows, false)).toEqual(rows);
  });

  it("strips every token from a read actor's answer and leaves the rest of the row", () => {
    const out = withoutShareTokens(rows, true);
    expect(out.some((row) => "share_token" in row)).toBe(false);
    expect(out).toEqual([
      { id: 1, status: "pending", coupon: { id: 9 } },
      { id: 2, status: "accepted", coupon: { id: 10 } },
    ]);
  });

  it("does not touch a row that never carried a token", () => {
    const plain = [{ id: 3, status: "revoked" }];
    expect(withoutShareTokens(plain, true)).toEqual(plain);
  });
});

describe("the vault handler uses that guard on both share lists", () => {
  it("guards my_shares and shared_with_me, not only one of them", () => {
    const guarded = handler.match(/withoutShareTokens\(hydrated, Boolean\(readActor\)\)/g) ?? [];
    expect(guarded.length).toBe(2);
    expect(handler).not.toMatch(/jsonResponseFor\(req, \{ data: hydrated \}\)/);
  });
});
