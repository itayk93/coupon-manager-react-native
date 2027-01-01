import { describe, expect, it } from "vitest";
import fs from "node:fs";

/**
 * The expiry job's push goes through the batch queue now, and the delivery
 * ledger it used to settle inline is settled by the flush instead. These are
 * source-level guards, in the same style as purchaseFlow.test.ts: the behaviour
 * itself needs a live database and a real device, but the contract that keeps
 * the ledger honest can be checked here.
 */
const read = (path: string) => fs.readFileSync(path, "utf8");

describe("expiry push goes through the batch", () => {
  const source = read("supabase/functions/send-expiry-alerts/index.ts");

  it("queues instead of sending on its own", () => {
    expect(source).toContain("queuePush(");
    expect(source).toContain("schedulePushFlush(");
    // A direct send here would bypass the batch and buzz a second time.
    expect(source).not.toContain("sendPushToRows(");
  });

  it("settles the ledger with the batch, not before it", () => {
    // The inline settle for the push channel is gone; email and in-app still
    // settle inline because they are not batched.
    expect(source).not.toContain("settle('push', days");
    expect(source).toContain("settle('email'");
    expect(source).toContain("settle('in_app'");
  });

  it("carries the coupon ids, window and channel the ledger needs", () => {
    expect(source).toContain("table: 'coupon_alerts'");
    expect(source).toContain("coupon_ids: pushClaimed.map((c) => c.id)");
    expect(source).toContain("window_days: days");
    expect(source).toContain("channel: 'push'");
  });
});

describe("the flush settles what the queue carried", () => {
  const source = read("supabase/functions/_shared/pushBatch.ts");

  it("writes the ledger the same two ways the sender did", () => {
    expect(source).toContain("settleLedgers(");
    expect(source).toContain("status: 'sent'");
    // A batch that did not go out drops its claim so the next run retries.
    expect(source).toContain(".eq('status', 'pending')");
    expect(source).toContain(".delete()");
  });

  it("reads the settlement back out of the claimed rows", () => {
    expect(source).toContain("'id, type, title, body, link, tag, icon_key, settle'");
    expect(source).toContain("settle: item.settle || null");
  });
});
