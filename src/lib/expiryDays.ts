/**
 * Whole days from today to an expiration date, counted as calendar days.
 *
 * The date is stored as YYYY-MM-DD, which `new Date()` reads as UTC midnight: in
 * Israel that is 02:00 (03:00 in summer), so by noon on the last usable day the
 * difference had already gone negative and the warning for that coupon vanished
 * exactly when it mattered.
 */
export function daysUntilExpiry(
  expiration: string | null | undefined,
  now: Date = new Date()
): number | null {
  if (!expiration) return null;
  const [year, month, day] = expiration.slice(0, 10).split("-").map(Number);
  if (!year || !month || !day) return null;
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((Date.UTC(year, month - 1, day) - todayUtc) / 86_400_000);
}

/** Hebrew counts 1 and 2 without a number, and "0 days" is not a sentence. */
export function remainingPhrase(days: number): string {
  if (days <= 0) return "הקופון פג היום";
  if (days === 1) return "נשאר יום אחד";
  if (days === 2) return "נשארו יומיים";
  return `נשארו ${days} ימים`;
}

export function dayLabel(days: number): string {
  if (days <= 0) return "היום";
  if (days === 1) return "מחר";
  if (days === 2) return "בעוד יומיים";
  return `בעוד ${days} ימים`;
}
