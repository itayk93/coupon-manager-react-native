/**
 * The monthly savings rank, measured in agorot.
 *
 * `monthSavings` is a sum of `amount * rate` products, so a real 50 arrives as 49.99999999999999
 * often enough to matter. Compared in shekels, that month is not bronze: the card shows ₪50.00,
 * calls it "התחלה", and asks for another ₪0.00 to reach bronze. `badges` already compares agorot for
 * the same reason; this is the same rule for the rank on the dashboard.
 *
 * Thresholds are fixed for now - personalisation is a product decision, not a default.
 */

export type SavingsLevel = { key: "bronze" | "silver" | "gold"; label: string; threshold: number };

export const SAVINGS_LEVELS: readonly SavingsLevel[] = [
  { key: "bronze", label: "ברונזה", threshold: 50 },
  { key: "silver", label: "כסף", threshold: 150 },
  { key: "gold", label: "זהב", threshold: 300 },
];

const agorot = (shekels: number) => Math.round(shekels * 100);

export type SavingsRank = {
  /** The highest level reached, or null below the first one. */
  level: SavingsLevel | null;
  /** The next level up, or null at the top. */
  next: SavingsLevel | null;
  /** Shekels still needed for `next`, never a hair's breadth below zero. */
  remaining: number;
  /** 0..1 through the current level. */
  progress: number;
};

export function savingsRank(monthSavings: number): SavingsRank {
  const saved = agorot(Number.isFinite(monthSavings) ? monthSavings : 0);
  const level = SAVINGS_LEVELS.filter((l) => saved >= agorot(l.threshold)).pop() ?? null;
  const next = SAVINGS_LEVELS.find((l) => saved < agorot(l.threshold)) ?? null;
  const floor = level ? agorot(level.threshold) : 0;
  const ceiling = next ? agorot(next.threshold) : floor;
  return {
    level,
    next,
    remaining: next ? (ceiling - saved) / 100 : 0,
    progress: next ? Math.min(1, Math.max(0, (saved - floor) / (ceiling - floor))) : 1,
  };
}
