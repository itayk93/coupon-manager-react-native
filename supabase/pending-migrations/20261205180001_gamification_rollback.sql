-- Rollback migration for 20261205180000_gamification.sql (kept unapplied).

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('gamification-challenge-settle-daily');
  end if;
exception
  when others then null;
end;
$$;

drop trigger if exists trg_coupon_usage_gamification_streak on public.coupon_usage;

drop function if exists public.trg_coupon_usage_streak();
drop function if exists public.gamification_state();
drop function if exists public.sync_weekly_quests();
drop function if exists public.sync_monthly_level();
drop function if exists public.register_streak_activity();
drop function if exists public.unlock_badge(text);
drop function if exists public.mark_gamification_seen(text, text[]);
drop function if exists public.challenge_create(integer);
drop function if exists public.challenge_respond(bigint, boolean);
drop function if exists public.challenge_cancel(bigint);
drop function if exists public.challenge_settle();
drop function if exists public._gamification_apply_streak(integer, timestamptz);
drop function if exists public._gamification_award_xp(integer, text, text, integer);
drop function if exists public._gamification_week_start(timestamptz);
drop function if exists public._gamification_caller_id();

drop table if exists public.friend_challenges;
drop table if exists public.gamification_badges;
drop table if exists public.gamification_levels;
drop table if exists public.weekly_quest_progress;
drop table if exists public.xp_events;
drop table if exists public.gamification_profile;
