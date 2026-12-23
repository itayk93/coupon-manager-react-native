export type PurchaseAmountParse =
  | { kind: "empty" }
  | { kind: "invalid" }
  | { kind: "valid"; value: number };

/**
 * Parses a purchase amount the user typed into a coupon row.
 *
 * - Blank (or a zero value) is an unused row, not an error.
 * - One decimal separator, up to two fractional digits, positive.
 * - Rejects a sign, an exponent, a second separator, or a sub-cent value
 *   ("1.2.3", "-1", "1e2", "0.001").
 */
export function parsePurchaseAmount(raw: string): PurchaseAmountParse {
  const trimmed = raw.trim();
  if (!trimmed) return { kind: "empty" };
  if (!/^\d{1,}([.,]\d{1,2})?$/.test(trimmed)) return { kind: "invalid" };
  const value = Number(trimmed.replace(",", "."));
  if (value <= 0) return { kind: "empty" };
  return { kind: "valid", value };
}
