import { describe, expect, it, vi } from "vitest";
import type { DecryptedCoupon } from "@/types/coupon";

vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: async () => null,
    setItem: async () => {},
    removeItem: async () => {},
  },
}));

import { restoreCouponRow } from "./walletCache";
import {
  pendingStructureOps,
  pendingValueOps,
  projectCouponDetail,
  projectWallet,
  temporaryPublicId,
  type PendingOp,
} from "./pendingOps";

const USER = 7;
const TEMPORARY_ID = -1;

/** A coupon added while offline: ₪100 on the card, nothing spent yet. */
const create = (value = 100): PendingOp => ({
  kind: "create",
  key: "k-create",
  at: "2027-01-02T03:00:00.000Z",
  couponId: TEMPORARY_ID,
  company: "BuyMe",
  coupon: {
    company: "BuyMe",
    code: "A",
    value,
    used_value: 0,
    ledger_used_value: 0,
    status: "פעיל",
  },
});

const usage = (amount: number): PendingOp => ({
  kind: "usage",
  key: "k-usage",
  at: "2027-01-02T03:05:00.000Z",
  couponId: TEMPORARY_ID,
  company: "BuyMe",
  amount,
  usage: {},
});

const matchesNew = (coupon: DecryptedCoupon) =>
  coupon.public_id === temporaryPublicId(TEMPORARY_ID);

describe("the detail row of a coupon added offline", () => {
  it("counts a queued usage once, so the detail agrees with the list", () => {
    const pending = [create(100), usage(60)];

    // What the wallet list shows: the coupon with its usage laid on.
    const list = projectWallet([], pending).find(matchesNew);
    // What the detail screen builds: the coupon itself, then its usage once.
    const base = projectWallet([], pendingStructureOps(pending)).find(matchesNew);
    const detail = projectCouponDetail(base!, pending);

    expect(list?.used_value).toBe(60);
    expect(detail.used_value).toBe(60);
    expect(detail.status).toBe("פעיל");
  });

  it("control: building the detail from every op counts the usage twice", () => {
    // What the screen did before the fix: the base already had the usage laid
    // on, and `select` laid it on again. The clamp inside `applyOp` then
    // reported a half-spent ₪100 coupon as fully spent.
    const pending = [create(100), usage(60)];

    const base = projectWallet([], pending).find(matchesNew);
    const detail = projectCouponDetail(base!, pending);

    expect(detail.used_value).toBe(100);
    expect(detail.status).toBe("נוצל");
  });

  it("keeps a queued delete of a new coupon out of the detail", () => {
    const pending: PendingOp[] = [create(100), { ...usage(0), kind: "delete", key: "k-del" }];

    expect(projectWallet([], pendingStructureOps(pending)).find(matchesNew)).toBeUndefined();
  });

  it("applies a queued edit once to a coupon that exists on the server", () => {
    const serverRow = {
      id: 42,
      public_id: "cpn_42",
      company: "BuyMe",
      code: "A",
      value: 100,
      used_value: 0,
      ledger_used_value: 0,
      status: "פעיל",
    } as unknown as DecryptedCoupon;
    const edit: PendingOp = {
      kind: "update",
      key: "k-edit",
      at: "2027-01-02T03:06:00.000Z",
      couponId: 42,
      company: "BuyMe",
      updates: { description: "edited offline" },
    };

    const detail = projectCouponDetail(serverRow, [edit]);

    expect(detail.description).toBe("edited offline");
    expect(pendingValueOps([edit])).toHaveLength(1);
    expect(pendingStructureOps([edit])).toHaveLength(0);
  });
});

describe("an edit that is only queued", () => {
  const edit: PendingOp = {
    kind: "update",
    key: "k-edit",
    at: "2027-01-02T03:06:00.000Z",
    couponId: 1,
    company: "BuyMe",
    updates: { description: "edited offline" },
  };
  const serverRow = {
    id: 1,
    company: "BuyMe",
    code: "A",
    description: "as the server has it",
    value: 100,
    used_value: 0,
    ledger_used_value: 0,
    status: "פעיל",
  } as unknown as DecryptedCoupon;

  it("is shown from the queue, not baked into the cached row", () => {
    // The cache is put back before the mutation resolves, so the row is the
    // server's copy and the projection is what shows the waiting edit.
    const cached = restoreCouponRow([{ ...serverRow, description: "edited offline" }], 1, serverRow);

    expect(cached[0].description).toBe("as the server has it");
    expect(projectCouponDetail(cached[0], [edit]).description).toBe("edited offline");
  });

  it("disappears when the server refuses it, instead of staying on screen", () => {
    const cached = restoreCouponRow([{ ...serverRow, description: "edited offline" }], 1, serverRow);

    const shown = projectCouponDetail(cached[0], [{ ...edit, failed: "refused" }]);

    expect(shown.description).toBe("as the server has it");
  });
});
