-- Gamification backend: XP, streaks, weekly quests, monthly levels, badges, friend challenges.
-- All timestamps and week/month boundaries use Asia/Jerusalem.
-- Week key = Sunday date: (d::date - extract(dow from d)::int).

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

create table if not exists public.gamification_profile (
  user_id integer primary key references public.users(id) on delete cascade,
  xp_total integer not null default 0 check (xp_total >= 0),
  current_streak_weeks integer not null default 0,
  longest_streak_weeks integer not null default 0,
  last_streak_week date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.gamification_profile enable row level security;
revoke all on public.gamification_profile from public, anon;
grant select on public.gamification_profile to authenticated;
grant all on public.gamification_profile to service_role;

create policy "Users can view their own gamification profile"
  on public.gamification_profile for select to authenticated
  using (user_id in (select id from public.users where auth_user_id = auth.uid()));

-- ---------------------------------------------------------------------------

create table if not exists public.xp_events (
  id bigint generated always as identity primary key,
  user_id integer not null references public.users(id) on delete cascade,
  source text not null check (source in ('quest', 'badge', 'streak', 'challenge')),
  source_key text not null,
  amount integer not null check (amount > 0 and amount <= 500),
  created_at timestamptz not null default now(),
  unique (user_id, source_key)
);

create index if not exists idx_xp_events_user_created
  on public.xp_events (user_id, created_at desc);

alter table public.xp_events enable row level security;
revoke all on public.xp_events from public, anon;
grant select on public.xp_events to authenticated;
grant all on public.xp_events to service_role;
grant usage, select on sequence public.xp_events_id_seq to service_role;

create policy "Users can view their own xp events"
  on public.xp_events for select to authenticated
  using (user_id in (select id from public.users where auth_user_id = auth.uid()));

-- ---------------------------------------------------------------------------

create table if not exists public.weekly_quest_progress (
  id bigint generated always as identity primary key,
  user_id integer not null references public.users(id) on delete cascade,
  week_start date not null,
  quest_key text not null check (quest_key in ('rescue', 'organize', 'first_saving')),
  progress integer not null default 0,
  target integer not null,
  xp integer not null,
  done_at timestamptz,
  awarded boolean not null default false,
  unique (user_id, week_start, quest_key)
);

create index if not exists idx_weekly_quest_progress_user_week
  on public.weekly_quest_progress (user_id, week_start desc);

alter table public.weekly_quest_progress enable row level security;
revoke all on public.weekly_quest_progress from public, anon;
grant select on public.weekly_quest_progress to authenticated;
grant all on public.weekly_quest_progress to service_role;
grant usage, select on sequence public.weekly_quest_progress_id_seq to service_role;

create policy "Users can view their own weekly quest progress"
  on public.weekly_quest_progress for select to authenticated
  using (user_id in (select id from public.users where auth_user_id = auth.uid()));

-- ---------------------------------------------------------------------------

create table if not exists public.gamification_levels (
  id bigint generated always as identity primary key,
  user_id integer not null references public.users(id) on delete cascade,
  month text not null check (month ~ '^\d{4}-\d{2}$'),
  level_key text not null check (level_key in ('bronze', 'silver', 'gold')),
  saved numeric not null,
  achieved_at timestamptz not null default now(),
  seen_at timestamptz,
  unique (user_id, month, level_key)
);

create index if not exists idx_gamification_levels_user_month
  on public.gamification_levels (user_id, month desc);

alter table public.gamification_levels enable row level security;
revoke all on public.gamification_levels from public, anon;
grant select on public.gamification_levels to authenticated;
grant all on public.gamification_levels to service_role;
grant usage, select on sequence public.gamification_levels_id_seq to service_role;

create policy "Users can view their own gamification levels"
  on public.gamification_levels for select to authenticated
  using (user_id in (select id from public.users where auth_user_id = auth.uid()));

-- ---------------------------------------------------------------------------

create table if not exists public.gamification_badges (
  id bigint generated always as identity primary key,
  user_id integer not null references public.users(id) on delete cascade,
  badge_key text not null,
  unlocked_at timestamptz not null default now(),
  seen_at timestamptz,
  unique (user_id, badge_key)
);

create index if not exists idx_gamification_badges_user
  on public.gamification_badges (user_id, unlocked_at desc);

alter table public.gamification_badges enable row level security;
revoke all on public.gamification_badges from public, anon;
grant select on public.gamification_badges to authenticated;
grant all on public.gamification_badges to service_role;
grant usage, select on sequence public.gamification_badges_id_seq to service_role;

create policy "Users can view their own gamification badges"
  on public.gamification_badges for select to authenticated
  using (user_id in (select id from public.users where auth_user_id = auth.uid()));

-- ---------------------------------------------------------------------------

create table if not exists public.friend_challenges (
  id bigint generated always as identity primary key,
  challenger_id integer not null references public.users(id) on delete cascade,
  challenged_id integer not null references public.users(id) on delete cascade,
  week_start date not null,
  kind text not null default 'save_more' check (kind in ('save_more')),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'completed', 'expired', 'cancelled')),
  challenger_saved numeric not null default 0,
  challenged_saved numeric not null default 0,
  winner_id integer references public.users(id),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  completed_at timestamptz,
  check (challenger_id <> challenged_id)
);

create unique index if not exists friend_challenges_one_open_per_pair
  on public.friend_challenges (least(challenger_id, challenged_id), greatest(challenger_id, challenged_id), week_start)
  where status in ('pending', 'accepted');

create index if not exists idx_friend_challenges_challenger
  on public.friend_challenges (challenger_id, week_start desc);

create index if not exists idx_friend_challenges_challenged
  on public.friend_challenges (challenged_id, week_start desc);

alter table public.friend_challenges enable row level security;
revoke all on public.friend_challenges from public, anon;
grant select on public.friend_challenges to authenticated;
grant all on public.friend_challenges to service_role;
grant usage, select on sequence public.friend_challenges_id_seq to service_role;

create policy "Users can view challenges they participate in"
  on public.friend_challenges for select to authenticated
  using (
    challenger_id in (select id from public.users where auth_user_id = auth.uid())
    or challenged_id in (select id from public.users where auth_user_id = auth.uid())
  );

-- ---------------------------------------------------------------------------
-- 2. Helpers (Asia/Jerusalem boundaries + XP award + caller resolution)
-- ---------------------------------------------------------------------------

create or replace function public._gamification_caller_id()
returns integer
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_user_id integer;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  select id into v_user_id from public.users where auth_user_id = v_uid limit 1;
  if v_user_id is null then
    raise exception 'User profile not found' using errcode = '42501';
  end if;
  return v_user_id;
end;
$$;

create or replace function public._gamification_week_start(p_ts timestamptz default now())
returns date
language sql
stable
as $$
  select (d - extract(dow from d)::int)
  from (select (p_ts at time zone 'Asia/Jerusalem')::date as d) s;
$$;

create or replace function public._gamification_award_xp(
  p_user_id integer,
  p_source text,
  p_source_key text,
  p_amount integer
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inserted integer := 0;
begin
  insert into public.gamification_profile (user_id)
  values (p_user_id)
  on conflict (user_id) do nothing;

  insert into public.xp_events (user_id, source, source_key, amount)
  values (p_user_id, p_source, p_source_key, p_amount)
  on conflict (user_id, source_key) do nothing;

  get diagnostics v_inserted = row_count;
  if v_inserted > 0 then
    update public.gamification_profile
    set xp_total = xp_total + p_amount,
        updated_at = now()
    where user_id = p_user_id;
    return true;
  end if;
  return false;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Streak update + coupon_usage trigger
-- ---------------------------------------------------------------------------

create or replace function public._gamification_apply_streak(p_user_id integer, p_ts timestamptz default now())
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_week date := public._gamification_week_start(p_ts);
  v_last date;
  v_cur integer;
  v_longest integer;
  v_milestone integer;
  v_xp integer;
begin
  insert into public.gamification_profile (user_id)
  values (p_user_id)
  on conflict (user_id) do nothing;

  select last_streak_week, current_streak_weeks, longest_streak_weeks
  into v_last, v_cur, v_longest
  from public.gamification_profile
  where user_id = p_user_id
  for update;

  if v_last = v_week then
    return;
  end if;

  if v_last = (v_week - 7) then
    v_cur := v_cur + 1;
  else
    v_cur := 1;
  end if;

  if v_cur > v_longest then
    v_longest := v_cur;
  end if;

  update public.gamification_profile
  set current_streak_weeks = v_cur,
      longest_streak_weeks = v_longest,
      last_streak_week = v_week,
      updated_at = now()
  where user_id = p_user_id;

  -- Streak milestone XP ladder: 4/8/12/26/52 -> 25/50/100/200/400
  v_xp := case v_cur
    when 4 then 25
    when 8 then 50
    when 12 then 100
    when 26 then 200
    when 52 then 400
    else 0
  end;

  if v_xp > 0 then
    perform public._gamification_award_xp(p_user_id, 'streak', 'streak:' || v_cur::text, v_xp);
  end if;
end;
$$;

create or replace function public.trg_coupon_usage_streak()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner_id integer;
begin
  select user_id into v_owner_id from public.coupon where id = new.coupon_id limit 1;
  if v_owner_id is not null then
    perform public._gamification_apply_streak(v_owner_id, coalesce(new.timestamp, now()));
  end if;
  return new;
end;
$$;

drop trigger if exists trg_coupon_usage_gamification_streak on public.coupon_usage;
create trigger trg_coupon_usage_gamification_streak
  after insert on public.coupon_usage
  for each row
  execute function public.trg_coupon_usage_streak();

-- ---------------------------------------------------------------------------
-- 4. Public RPCs (authenticated only)
-- ---------------------------------------------------------------------------

create or replace function public.register_streak_activity()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id integer := public._gamification_caller_id();
  v_profile public.gamification_profile%rowtype;
begin
  perform public._gamification_apply_streak(v_user_id, now());
  select * into v_profile from public.gamification_profile where user_id = v_user_id;
  return to_jsonb(v_profile);
end;
$$;

create or replace function public.sync_weekly_quests()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id integer := public._gamification_caller_id();
  v_week_start date := public._gamification_week_start(now());
  v_week_end date := v_week_start + 7;
  v_rescue_count integer := 0;
  v_organize_count integer := 0;
  v_first_saving_count integer := 0;
  v_rec record;
  v_done boolean;
  v_awarded boolean;
  v_rows jsonb;
begin
  -- rescue: usage this week of a coupon expiring within 14 days of usage
  select count(*) into v_rescue_count
  from public.coupon_usage cu
  join public.coupon c on c.id = cu.coupon_id
  where c.user_id = v_user_id
    and (cu.timestamp at time zone 'Asia/Jerusalem')::date >= v_week_start
    and (cu.timestamp at time zone 'Asia/Jerusalem')::date < v_week_end
    and c.expiration is not null
    and c.expiration::date >= (cu.timestamp at time zone 'Asia/Jerusalem')::date
    and c.expiration::date <= ((cu.timestamp at time zone 'Asia/Jerusalem')::date + 14);

  -- organize: 3 coupons with date_added this week
  select count(*) into v_organize_count
  from public.coupon c
  where c.user_id = v_user_id
    and (c.date_added at time zone 'Asia/Jerusalem')::date >= v_week_start
    and (c.date_added at time zone 'Asia/Jerusalem')::date < v_week_end;

  -- first_saving: any usage this week
  select count(*) into v_first_saving_count
  from public.coupon_usage cu
  join public.coupon c on c.id = cu.coupon_id
  where c.user_id = v_user_id
    and (cu.timestamp at time zone 'Asia/Jerusalem')::date >= v_week_start
    and (cu.timestamp at time zone 'Asia/Jerusalem')::date < v_week_end;

  for v_rec in
    select * from (values
      ('rescue', least(v_rescue_count, 1), 1, 50),
      ('organize', least(v_organize_count, 3), 3, 30),
      ('first_saving', least(v_first_saving_count, 1), 1, 20)
    ) as q(quest_key, progress, target, xp)
  loop
    v_done := v_rec.progress >= v_rec.target;
    v_awarded := false;
    if v_done then
      v_awarded := public._gamification_award_xp(
        v_user_id,
        'quest',
        'quest:' || v_rec.quest_key || ':' || v_week_start::text,
        v_rec.xp
      );
    end if;

    insert into public.weekly_quest_progress (
      user_id, week_start, quest_key, progress, target, xp, done_at, awarded
    ) values (
      v_user_id, v_week_start, v_rec.quest_key, v_rec.progress, v_rec.target, v_rec.xp,
      case when v_done then now() else null end,
      v_done
    )
    on conflict (user_id, week_start, quest_key) do update set
      progress = excluded.progress,
      done_at = coalesce(public.weekly_quest_progress.done_at, excluded.done_at),
      awarded = public.weekly_quest_progress.awarded or excluded.awarded;
  end loop;

  select coalesce(jsonb_agg(to_jsonb(w) order by w.quest_key), '[]'::jsonb)
  into v_rows
  from public.weekly_quest_progress w
  where w.user_id = v_user_id and w.week_start = v_week_start;

  return v_rows;
end;
$$;

create or replace function public.sync_monthly_level()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id integer := public._gamification_caller_id();
  v_month text := to_char(now() at time zone 'Asia/Jerusalem', 'YYYY-MM');
  v_saved numeric := 0;
  v_lvl record;
  v_rows jsonb;
begin
  select coalesce(saved, 0) into v_saved
  from public.monthly_summaries
  where user_id = v_user_id and month = v_month
  limit 1;

  for v_lvl in
    select * from (values
      ('bronze', 50::numeric),
      ('silver', 150::numeric),
      ('gold', 300::numeric)
    ) as l(level_key, threshold)
  loop
    if v_saved >= v_lvl.threshold then
      insert into public.gamification_levels (user_id, month, level_key, saved)
      values (v_user_id, v_month, v_lvl.level_key, v_saved)
      on conflict (user_id, month, level_key) do nothing;
    end if;
  end loop;

  select coalesce(jsonb_agg(to_jsonb(gl) order by gl.achieved_at), '[]'::jsonb)
  into v_rows
  from public.gamification_levels gl
  where gl.user_id = v_user_id and gl.month = v_month;

  return v_rows;
end;
$$;

create or replace function public.unlock_badge(p_badge_key text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id integer := public._gamification_caller_id();
  v_eligible boolean := false;
  v_xp integer := 0;
  v_inserted integer := 0;
begin
  case p_badge_key
    when 'first_rescue' then
      v_xp := 25;
      select exists (
        select 1 from public.coupon_usage cu
        join public.coupon c on c.id = cu.coupon_id
        where c.user_id = v_user_id
          and c.expiration is not null
          and c.expiration::date >= (cu.timestamp at time zone 'Asia/Jerusalem')::date
          and c.expiration::date <= ((cu.timestamp at time zone 'Asia/Jerusalem')::date + 14)
      ) into v_eligible;
    when 'ten_uses' then
      v_xp := 50;
      select count(*) >= 10 into v_eligible
      from public.coupon_usage cu
      join public.coupon c on c.id = cu.coupon_id
      where c.user_id = v_user_id;
    when 'hundred_saved_month' then
      v_xp := 50;
      select exists (
        select 1 from public.monthly_summaries
        where user_id = v_user_id and saved >= 100
      ) into v_eligible;
    when 'organized_10' then
      v_xp := 30;
      select exists (
        select 1 from (
          select public._gamification_week_start(date_added) as wk, count(*) as cnt
          from public.coupon
          where user_id = v_user_id
          group by 1
        ) s where s.cnt >= 10
      ) into v_eligible;
    when 'streak_4' then
      v_xp := 0;
      select coalesce(longest_streak_weeks, 0) >= 4 into v_eligible
      from public.gamification_profile where user_id = v_user_id;
    when 'gift_giver' then
      v_xp := 40;
      select exists (
        select 1 from public.coupon_shares
        where owner_user_id = v_user_id and claimed_at is not null
      ) into v_eligible;
    when 'challenge_winner' then
      v_xp := 0;
      select exists (
        select 1 from public.friend_challenges
        where winner_id = v_user_id and status = 'completed'
      ) into v_eligible;
    when 'gold_month' then
      v_xp := 80;
      select exists (
        select 1 from public.monthly_summaries
        where user_id = v_user_id and saved >= 300
      ) into v_eligible;
    else
      raise exception 'Unknown badge key: %', p_badge_key using errcode = '22023';
  end case;

  if not v_eligible then
    return jsonb_build_object('unlocked', false, 'newly_unlocked', false);
  end if;

  insert into public.gamification_badges (user_id, badge_key)
  values (v_user_id, p_badge_key)
  on conflict (user_id, badge_key) do nothing;

  get diagnostics v_inserted = row_count;
  if v_inserted > 0 and v_xp > 0 then
    perform public._gamification_award_xp(v_user_id, 'badge', 'badge:' || p_badge_key, v_xp);
  end if;

  return jsonb_build_object('unlocked', true, 'newly_unlocked', v_inserted > 0);
end;
$$;

create or replace function public.mark_gamification_seen(p_kind text, p_keys text[])
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id integer := public._gamification_caller_id();
  v_count integer := 0;
begin
  if p_kind = 'badge' then
    update public.gamification_badges
    set seen_at = now()
    where user_id = v_user_id and badge_key = any(p_keys) and seen_at is null;
    get diagnostics v_count = row_count;
  elsif p_kind = 'level' then
    update public.gamification_levels
    set seen_at = now()
    where user_id = v_user_id
      and (month || ':' || level_key) = any(p_keys)
      and seen_at is null;
    get diagnostics v_count = row_count;
  else
    raise exception 'Invalid kind: %', p_kind using errcode = '22023';
  end if;
  return v_count;
end;
$$;

create or replace function public.challenge_create(p_challenged_user_id integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id integer := public._gamification_caller_id();
  v_week_start date := public._gamification_week_start(now());
  v_open_count integer := 0;
  v_row public.friend_challenges%rowtype;
begin
  if p_challenged_user_id = v_user_id then
    raise exception 'Cannot challenge yourself' using errcode = '22023';
  end if;

  if not exists (select 1 from public.users where id = p_challenged_user_id) then
    raise exception 'Challenged user not found' using errcode = '22023';
  end if;

  select count(*) into v_open_count
  from public.friend_challenges
  where (challenger_id = v_user_id or challenged_id = v_user_id)
    and status in ('pending', 'accepted');

  if v_open_count >= 5 then
    raise exception 'Too many open challenges' using errcode = '22023';
  end if;

  insert into public.friend_challenges (challenger_id, challenged_id, week_start)
  values (v_user_id, p_challenged_user_id, v_week_start)
  returning * into v_row;

  insert into public.notifications (user_id, type, title, message, timestamp)
  values (
    p_challenged_user_id,
    'challenge_received',
    'אתגר חדש מחבר',
    'קיבלת הזמנה לאתגר חיסכון שבועי',
    now()
  );

  return to_jsonb(v_row);
exception
  when unique_violation then
    raise exception 'An open challenge already exists for this week' using errcode = '23505';
end;
$$;

create or replace function public.challenge_respond(p_challenge_id bigint, p_accept boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id integer := public._gamification_caller_id();
  v_row public.friend_challenges%rowtype;
begin
  update public.friend_challenges
  set status = case when p_accept then 'accepted' else 'declined' end,
      responded_at = now()
  where id = p_challenge_id
    and challenged_id = v_user_id
    and status = 'pending'
  returning * into v_row;

  if v_row.id is null then
    raise exception 'Challenge not found or not pending' using errcode = '22023';
  end if;

  if p_accept then
    insert into public.notifications (user_id, type, title, message, timestamp)
    values (
      v_row.challenger_id,
      'challenge_accepted',
      'האתגר אושר!',
      'החבר שלך קיבל את אתגר החיסכון השבועי',
      now()
    );
  end if;

  return to_jsonb(v_row);
end;
$$;

create or replace function public.challenge_cancel(p_challenge_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id integer := public._gamification_caller_id();
  v_row public.friend_challenges%rowtype;
begin
  update public.friend_challenges
  set status = 'cancelled'
  where id = p_challenge_id
    and challenger_id = v_user_id
    and status = 'pending'
  returning * into v_row;

  if v_row.id is null then
    raise exception 'Challenge not found or cannot be cancelled' using errcode = '22023';
  end if;

  return to_jsonb(v_row);
end;
$$;

create or replace function public.challenge_settle()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current_week date := public._gamification_week_start(now());
  v_ch record;
  v_s1 numeric;
  v_s2 numeric;
  v_winner integer;
  v_settled integer := 0;
begin
  -- Expire unaccepted pending challenges from past weeks
  update public.friend_challenges
  set status = 'expired'
  where status = 'pending' and week_start < v_current_week;

  for v_ch in
    select * from public.friend_challenges
    where status = 'accepted' and week_start < v_current_week
    for update
  loop
    select coalesce(sum(cu.used_amount), 0) into v_s1
    from public.coupon_usage cu
    join public.coupon c on c.id = cu.coupon_id
    where c.user_id = v_ch.challenger_id
      and (cu.timestamp at time zone 'Asia/Jerusalem')::date >= v_ch.week_start
      and (cu.timestamp at time zone 'Asia/Jerusalem')::date < (v_ch.week_start + 7);

    select coalesce(sum(cu.used_amount), 0) into v_s2
    from public.coupon_usage cu
    join public.coupon c on c.id = cu.coupon_id
    where c.user_id = v_ch.challenged_id
      and (cu.timestamp at time zone 'Asia/Jerusalem')::date >= v_ch.week_start
      and (cu.timestamp at time zone 'Asia/Jerusalem')::date < (v_ch.week_start + 7);

    if v_s1 > v_s2 then
      v_winner := v_ch.challenger_id;
    elsif v_s2 > v_s1 then
      v_winner := v_ch.challenged_id;
    else
      v_winner := null;
    end if;

    update public.friend_challenges
    set challenger_saved = v_s1,
        challenged_saved = v_s2,
        winner_id = v_winner,
        status = 'completed',
        completed_at = now()
    where id = v_ch.id;

    if v_winner is not null then
      perform public._gamification_award_xp(
        v_winner,
        'challenge',
        'challenge:' || v_ch.id::text || ':winner',
        40
      );
    end if;

    insert into public.notifications (user_id, type, title, message, timestamp)
    values
      (v_ch.challenger_id, 'challenge_completed', 'האתגר הסתיים', 'תוצאות אתגר החיסכון השבועי מוכנות', now()),
      (v_ch.challenged_id, 'challenge_completed', 'האתגר הסתיים', 'תוצאות אתגר החיסכון השבועי מוכנות', now());

    v_settled := v_settled + 1;
  end loop;

  return v_settled;
end;
$$;

create or replace function public.gamification_state()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id integer := public._gamification_caller_id();
  v_profile public.gamification_profile%rowtype;
  v_quests jsonb;
  v_levels jsonb;
  v_unseen_badges integer := 0;
  v_challenges jsonb;
begin
  perform public.challenge_settle();
  v_quests := public.sync_weekly_quests();
  v_levels := public.sync_monthly_level();

  insert into public.gamification_profile (user_id)
  values (v_user_id)
  on conflict (user_id) do nothing;

  select * into v_profile from public.gamification_profile where user_id = v_user_id;

  select count(*) into v_unseen_badges
  from public.gamification_badges
  where user_id = v_user_id and seen_at is null;

  select coalesce(jsonb_agg(to_jsonb(fc) order by fc.created_at desc), '[]'::jsonb)
  into v_challenges
  from public.friend_challenges fc
  where (fc.challenger_id = v_user_id or fc.challenged_id = v_user_id)
    and fc.status in ('pending', 'accepted');

  return jsonb_build_object(
    'profile', to_jsonb(v_profile),
    'quests', v_quests,
    'levels', v_levels,
    'unseen_badges', v_unseen_badges,
    'challenges', v_challenges
  );
end;
$$;

-- Lock down RPC execution to authenticated only
revoke execute on function public._gamification_caller_id() from public, anon;
revoke execute on function public._gamification_award_xp(integer, text, text, integer) from public, anon;
revoke execute on function public._gamification_apply_streak(integer, timestamptz) from public, anon;
revoke execute on function public.trg_coupon_usage_streak() from public, anon;

do $$
declare
  fn text;
begin
  foreach fn in array array[
    'public.gamification_state()',
    'public.sync_weekly_quests()',
    'public.sync_monthly_level()',
    'public.register_streak_activity()',
    'public.unlock_badge(text)',
    'public.mark_gamification_seen(text, text[])',
    'public.challenge_create(integer)',
    'public.challenge_respond(bigint, boolean)',
    'public.challenge_cancel(bigint)',
    'public.challenge_settle()'
  ]
  loop
    execute format('revoke execute on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end;
$$;

-- Daily pg_cron settlement (safe if pg_cron extension is enabled)
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule(
      'gamification-challenge-settle-daily',
      '15 0 * * *',
      'select public.challenge_settle();'
    );
  end if;
exception
  when others then null;
end;
$$;
