import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import type { BadgeKey, LevelKey, QuestKey } from "@/lib/gamificationDefs";

export const GAMIFICATION_BACKEND_ENABLED = false;

export type GamificationProfile = {
  user_id: number;
  xp_total: number;
  current_streak_weeks: number;
  longest_streak_weeks: number;
  last_streak_week: string | null;
};

export type WeeklyQuestRow = {
  quest_key: QuestKey;
  week_start: string;
  progress: number;
  target: number;
  xp: number;
  done_at: string | null;
  awarded: boolean;
};

export type GamificationLevelRow = {
  month: string;
  level_key: LevelKey;
  saved: number;
  achieved_at: string;
  seen_at: string | null;
};

export type FriendChallengeRow = {
  id: number;
  challenger_id: number;
  challenged_id: number;
  week_start: string;
  kind: "save_more";
  status: "pending" | "accepted" | "declined" | "completed" | "expired" | "cancelled";
  challenger_saved: number;
  challenged_saved: number;
  winner_id: number | null;
  created_at: string;
  responded_at: string | null;
  completed_at: string | null;
};

export type GamificationState = {
  profile: GamificationProfile | null;
  quests: WeeklyQuestRow[];
  levels: GamificationLevelRow[];
  unseen_badges: number;
  challenges: FriendChallengeRow[];
  backendAvailable: boolean;
};

export const EMPTY_GAMIFICATION_STATE: GamificationState = {
  profile: null,
  quests: [],
  levels: [],
  unseen_badges: 0,
  challenges: [],
  backendAvailable: false,
};

export function isRpcMissingError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const err = error as { code?: string; status?: number; message?: string };
  return (
    err.code === "42883" ||
    err.code === "PGRST202" ||
    err.status === 404 ||
    (typeof err.message === "string" && err.message.includes("42883"))
  );
}

export async function fetchGamificationState(): Promise<GamificationState> {
  if (!GAMIFICATION_BACKEND_ENABLED) {
    return EMPTY_GAMIFICATION_STATE;
  }

  const { data, error } = await supabase.rpc("gamification_state");
  if (error) {
    if (isRpcMissingError(error)) {
      return EMPTY_GAMIFICATION_STATE;
    }
    throw error;
  }

  const payload = (data ?? {}) as Partial<GamificationState>;
  return {
    profile: payload.profile ?? null,
    quests: Array.isArray(payload.quests) ? payload.quests : [],
    levels: Array.isArray(payload.levels) ? payload.levels : [],
    unseen_badges: typeof payload.unseen_badges === "number" ? payload.unseen_badges : 0,
    challenges: Array.isArray(payload.challenges) ? payload.challenges : [],
    backendAvailable: true,
  };
}

export const GAMIFICATION_QUERY_KEY = ["gamification", "state"] as const;

export function useGamificationState(enabled = true) {
  return useQuery({
    queryKey: GAMIFICATION_QUERY_KEY,
    queryFn: fetchGamificationState,
    enabled: enabled && GAMIFICATION_BACKEND_ENABLED,
    staleTime: 60_000,
  });
}

export function useMarkGamificationSeen() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ kind, keys }: { kind: "badge" | "level"; keys: string[] }) => {
      if (!GAMIFICATION_BACKEND_ENABLED || keys.length === 0) return 0;
      const { data, error } = await supabase.rpc("mark_gamification_seen", {
        p_kind: kind,
        p_keys: keys,
      });
      if (error) {
        if (isRpcMissingError(error)) return 0;
        throw error;
      }
      return typeof data === "number" ? data : 0;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: GAMIFICATION_QUERY_KEY });
    },
  });
}

export function useUnlockBadge() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (badgeKey: BadgeKey) => {
      if (!GAMIFICATION_BACKEND_ENABLED) return { unlocked: false, newly_unlocked: false };
      const { data, error } = await supabase.rpc("unlock_badge", { p_badge_key: badgeKey });
      if (error) {
        if (isRpcMissingError(error)) return { unlocked: false, newly_unlocked: false };
        throw error;
      }
      return (data ?? { unlocked: false, newly_unlocked: false }) as {
        unlocked: boolean;
        newly_unlocked: boolean;
      };
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: GAMIFICATION_QUERY_KEY });
    },
  });
}

export function useChallengeActions() {
  const qc = useQueryClient();
  const invalidate = () => void qc.invalidateQueries({ queryKey: GAMIFICATION_QUERY_KEY });

  const create = useMutation({
    mutationFn: async (challengedUserId: number) => {
      const { data, error } = await supabase.rpc("challenge_create", {
        p_challenged_user_id: challengedUserId,
      });
      if (error) throw error;
      return data as FriendChallengeRow;
    },
    onSuccess: invalidate,
  });

  const respond = useMutation({
    mutationFn: async ({ challengeId, accept }: { challengeId: number; accept: boolean }) => {
      const { data, error } = await supabase.rpc("challenge_respond", {
        p_challenge_id: challengeId,
        p_accept: accept,
      });
      if (error) throw error;
      return data as FriendChallengeRow;
    },
    onSuccess: invalidate,
  });

  const cancel = useMutation({
    mutationFn: async (challengeId: number) => {
      const { data, error } = await supabase.rpc("challenge_cancel", {
        p_challenge_id: challengeId,
      });
      if (error) throw error;
      return data as FriendChallengeRow;
    },
    onSuccess: invalidate,
  });

  return { create, respond, cancel };
}
