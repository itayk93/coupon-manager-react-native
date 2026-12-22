-- Remaining database findings of the 2026-12-22 review.

-- ---------------------------------------------------------------------------
-- 1. Accepting a transferred coupon. The guard refused every owner change,
--    including the one respond_to_coupon_share makes, and that function then
--    failed on an ambiguous column, so no transfer could ever complete. The only owner change let through now is the one a pending
--    transfer invitation describes, made by that function (runs as postgres).
-- ---------------------------------------------------------------------------
create or replace function public.prevent_coupon_user_id_change()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $function$
begin
  if old.user_id is distinct from new.user_id
     and not (current_user = 'postgres' and exists (
       select 1 from public.coupon_shares s
       where s.coupon_id = old.id
         and s.share_type = 'transfer'
         and s.status = 'pending'
         and s.share_expires_at > now()
         and s.shared_by_user_id = old.user_id
         and s.shared_with_user_id = new.user_id)) then
    raise exception 'Security violation: Reassigning coupon.user_id is strictly forbidden (coupon_id=%, old_user_id=%, new_user_id=%)',
      old.id, old.user_id, new.user_id;
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.respond_to_coupon_share(p_share_id integer, p_accept boolean)
 RETURNS TABLE(share_id integer, new_status text, coupon_id integer, share_type text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_user integer; v_share public.coupon_shares%rowtype; v_sale public.coupon_sales%rowtype;
begin
  v_user := public.app_user_id();
  if v_user is null then raise exception 'NOT_AUTHENTICATED' using errcode = '28000'; end if;
  select * into v_share from public.coupon_shares where id = p_share_id for update;
  if not found or v_share.shared_with_user_id <> v_user then raise exception 'SHARE_NOT_FOUND' using errcode = '42501'; end if;
  if v_share.status <> 'pending' or v_share.share_expires_at <= now() then raise exception 'SHARE_NOT_PENDING' using errcode = '22023'; end if;
  if not p_accept then
    update public.coupon_shares set status='declined' where id=p_share_id;
    if v_share.sale_id is not null then update public.coupon_sales set status='declined',updated_at=now() where id=v_share.sale_id; end if;
    return query select v_share.id,'declined'::text,v_share.coupon_id,v_share.share_type; return;
  end if;
  perform 1 from public.coupon where id=v_share.coupon_id and user_id=v_share.shared_by_user_id and deleted_at is null for update;
  if not found then raise exception 'COUPON_NOT_FOUND' using errcode = '42501'; end if;
  if v_share.share_type='transfer' then
    -- Automatic balance updates belong to the previous owner's account.
    update public.coupon set user_id=v_user,auto_update=false,auto_download_details=null,status=case when used_value>=value then 'נוצל' else 'פעיל' end where id=v_share.coupon_id;
    update public.coupon_shares set status='transferred',accepted_at=now() where id=p_share_id;
    if v_share.sale_id is not null then
      update public.coupon_sales set status='completed',buyer_user_id=v_user,sold_at=now(),updated_at=now() where id=v_share.sale_id;
    end if;
    -- Qualified: coupon_id is also one of this function's output columns.
    update public.coupon_shares s set status='revoked',revoked_at=now()
      where s.coupon_id=v_share.coupon_id and s.id<>p_share_id and s.status in ('pending','accepted');
    return query select v_share.id,'transferred'::text,v_share.coupon_id,v_share.share_type;
  else
    update public.coupon_shares set status='accepted',accepted_at=now() where id=p_share_id;
    return query select v_share.id,'accepted'::text,v_share.coupon_id,v_share.share_type;
  end if;
end $function$;

-- ---------------------------------------------------------------------------
-- 2. The gift badge read columns that do not exist and always failed.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.unlock_badge(p_badge_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
        where shared_by_user_id = v_user_id and accepted_at is not null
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
$function$;

-- ---------------------------------------------------------------------------
-- 3. Challenge invitations: at most five a day, cancelled ones included.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.challenge_create(p_challenged_user_id integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_user_id integer := public._gamification_caller_id();
  v_week_start date := public._gamification_week_start(now());
  v_open_count integer := 0;
  v_row public.friend_challenges%rowtype;
begin
  -- One at a time per person, so parallel calls cannot slip under the caps.
  perform pg_advisory_xact_lock(hashtextextended('challenge:' || v_user_id::text, 0));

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

  -- Cancelling frees an open slot but the invitation was already delivered, so
  -- invitations are also counted by the day.
  if (select count(*) from public.friend_challenges
      where challenger_id = v_user_id and created_at > now() - interval '24 hours') >= 5 then
    raise exception 'Too many challenges today' using errcode = '22023';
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
$function$;

-- ---------------------------------------------------------------------------
-- 4. Consent evidence and feature flags are written by the server only.
-- ---------------------------------------------------------------------------
revoke insert, update, delete on public.user_consents from authenticated;
revoke insert, update, delete on public.user_feature_overrides from authenticated;

-- ---------------------------------------------------------------------------
-- 5. Grants nobody uses. TRUNCATE ignores row level security.
-- ---------------------------------------------------------------------------
do $$
declare t record;
begin
  for t in select c.oid::regclass as name from pg_class c
           where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v')
             and pg_get_userbyid(c.relowner) = 'postgres' loop
    execute format('revoke truncate, trigger, references on %s from anon, authenticated', t.name);
  end loop;
end $$;
alter default privileges for role postgres in schema public revoke truncate, trigger, references on tables from anon, authenticated;
revoke all on public.coupon_sales, public.ip_geo, public.referral_admin_rows, public.referral_applications,
  public.referral_campaign_overview, public.security_incidents from anon;

-- ---------------------------------------------------------------------------
-- 6. Fixed search_path, a duplicate policy, two duplicate indexes and the
--    foreign keys that are actually searched.
-- ---------------------------------------------------------------------------
alter function public.guard_referral_attribution() set search_path = public, pg_temp;
alter function public.referral_qualifying_actions() set search_path = public, pg_temp;
alter function public.referral_random_code() set search_path = public, pg_temp;
alter function public._gamification_week_start(timestamptz) set search_path = public, pg_temp;
drop policy if exists newsletters_admin_only on public.newsletters;
drop index if exists public.idx_monthly_summaries_user_month;
drop index if exists public.users_auth_user_id_idx;
create index if not exists coupon_shares_shared_with_idx on public.coupon_shares (shared_with_user_id);
create index if not exists coupon_shares_shared_by_idx on public.coupon_shares (shared_by_user_id);
create index if not exists gpt_usage_user_id_idx on public.gpt_usage (user_id);
create index if not exists newsletter_sendings_user_id_idx on public.newsletter_sendings (user_id);
create index if not exists coupon_purchases_user_id_idx on public.coupon_purchases (user_id);

-- ---------------------------------------------------------------------------
-- 7. IP geolocation is only used for reports: hourly is enough.
-- ---------------------------------------------------------------------------
select cron.schedule('ip-geo-enrich', '7 * * * *', 'select public.trigger_enrich_ip_geo();');
