-- Internal gamification helpers take the user id as an argument and do not
-- check the caller, so any signed-in user could grant points or reset a streak
-- for anyone. Every legitimate caller (sync_weekly_quests, unlock_badge,
-- register_streak_activity, the coupon_usage trigger, the settle cron job) is
-- SECURITY DEFINER and owned by postgres, and keeps working without the grant.
revoke execute on function public._gamification_award_xp(integer, text, text, integer) from public, anon, authenticated;
revoke execute on function public._gamification_apply_streak(integer, timestamptz) from public, anon, authenticated;
revoke execute on function public.trg_coupon_usage_streak() from public, anon, authenticated;
revoke execute on function public.challenge_settle() from public, anon, authenticated;

-- Left over from a one-off upload: let anyone, without an account, create the
-- file the app shows as this company's logo.
drop policy if exists tmp_upload_tiv_taam_logo on storage.objects;
