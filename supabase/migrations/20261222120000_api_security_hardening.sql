-- API security hardening (OWASP API review, 2026-12-22).

-- ---------------------------------------------------------------------------
-- 1. One limiter for every Edge Function that spends money or sends mail.
--    Keys arrive already hashed, so no address or IP is stored here.
-- ---------------------------------------------------------------------------
create table if not exists public.request_limits (
  key_hash text primary key,
  window_at timestamptz not null default now(),
  window_seconds integer not null,
  count integer not null default 1
);
alter table public.request_limits enable row level security;
revoke all on public.request_limits from public, anon, authenticated;
grant all on public.request_limits to service_role;

-- True when the call is allowed. The upsert takes the row lock, so parallel
-- requests are counted one by one and cannot all slip under the same cap.
create or replace function public.take_request_limit(p_key_hash text, p_max integer, p_window_seconds integer)
returns boolean
language sql
security invoker
set search_path = public, pg_temp
as $$
  insert into public.request_limits as l (key_hash, window_seconds)
  values (p_key_hash, p_window_seconds)
  on conflict (key_hash) do update set
    count = case when l.window_at <= now() - make_interval(secs => p_window_seconds) then 1
                 else least(l.count + 1, p_max + 1) end,
    window_at = case when l.window_at <= now() - make_interval(secs => p_window_seconds) then now()
                     else l.window_at end,
    window_seconds = p_window_seconds
  returning l.count <= p_max;
$$;
revoke all on function public.take_request_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.take_request_limit(text, integer, integer) to service_role;

select cron.schedule('request-limits-prune', '27 3 * * *',
  $$delete from public.request_limits where window_at < now() - make_interval(secs => window_seconds);$$);

-- ---------------------------------------------------------------------------
-- 2. Rows only the server may write. Reading stays as it was.
--    gpt_usage: a user could delete their own usage history.
--    coupon_shares: an owner could insert an already-accepted share, skipping
--    the recipient's approval. respond_to_coupon_share is SECURITY DEFINER.
--    push_subscriptions: rows hold a URL the server later calls, so they must
--    pass the endpoint check in push-notifications.
-- ---------------------------------------------------------------------------
revoke insert, update, delete, truncate on public.gpt_usage from authenticated;
revoke insert, update, delete, truncate on public.coupon_shares from authenticated;
revoke insert, update, delete, truncate on public.push_subscriptions from authenticated;
