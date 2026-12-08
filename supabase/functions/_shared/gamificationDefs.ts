// Single source of truth for gamification definitions (server-side).
// Mirrored by src/lib/gamificationDefs.ts and verified by gamificationDefs.test.ts.

export type QuestKey = 'rescue' | 'organize' | 'first_saving';
export type LevelKey = 'bronze' | 'silver' | 'gold';
export type BadgeKey =
  | 'first_rescue'
  | 'ten_uses'
  | 'hundred_saved_month'
  | 'organized_10'
  | 'streak_4'
  | 'gift_giver'
  | 'challenge_winner'
  | 'gold_month';

export const QUEST_DEFINITIONS: Record<QuestKey, { key: QuestKey; target: number; xp: number }> = {
  rescue: { key: 'rescue', target: 1, xp: 50 },
  organize: { key: 'organize', target: 3, xp: 30 },
  first_saving: { key: 'first_saving', target: 1, xp: 20 },
};

export const LEVEL_THRESHOLDS: Record<LevelKey, number> = {
  bronze: 50,
  silver: 150,
  gold: 300,
};

export const STREAK_MILESTONE_XP: Record<number, number> = {
  4: 25,
  8: 50,
  12: 100,
  26: 200,
  52: 400,
};

export const BADGE_CATALOG: Record<BadgeKey, { key: BadgeKey; xp: number; condition: string }> = {
  first_rescue: { key: 'first_rescue', xp: 25, condition: 'First expiring coupon used before expiry' },
  ten_uses: { key: 'ten_uses', xp: 50, condition: '10 ledger usage rows lifetime' },
  hundred_saved_month: { key: 'hundred_saved_month', xp: 50, condition: '100 ILS saved in one calendar month' },
  organized_10: { key: 'organized_10', xp: 30, condition: '10 coupons added in one week' },
  streak_4: { key: 'streak_4', xp: 0, condition: '4-week streak (XP awarded via streak milestone)' },
  gift_giver: { key: 'gift_giver', xp: 40, condition: 'A shared coupon claimed by a friend' },
  challenge_winner: { key: 'challenge_winner', xp: 0, condition: 'First challenge win (XP awarded via challenge)' },
  gold_month: { key: 'gold_month', xp: 80, condition: 'Gold monthly level (300 ILS saved)' },
};
