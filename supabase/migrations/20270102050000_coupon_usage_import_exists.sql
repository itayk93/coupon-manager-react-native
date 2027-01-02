-- 20270102050000_coupon_usage_import_exists.sql
--
-- The offline queue keeps a usage on the phone when a send went out and no answer came back. The
-- server may well have recorded it, and the app then lays the queued usage over the server's wallet
-- on every render, so the coupon reads as spent twice: a wallet at 50 used with the same 50 still
-- queued projects to 100 and shows "נוצל" until a replay succeeds. On a phone with no signal that
-- is hours, on a coupon that still has money on it.
--
-- The fix needs one bit the client cannot currently get. coupon_usage_imports has no grant to
-- authenticated and no policies at all, so a signed-in user cannot read even their own rows, and it
-- should stay that way: the table holds one row per import attempt and nothing on screen needs it.
-- This function answers the single question the queue needs - "did my own key land?" - as a boolean,
-- and never exposes a row.
--
-- Scope, deliberately: the answer is computed from public.app_user_id(), the same resolution every
-- other RPC here uses, so a caller can only ever ask about their own keys and cannot probe another
-- user's. A key shorter than the eight characters the writer treats as an import key is answered
-- false without a lookup, matching record_coupon_usage's own threshold, so a guess cannot be
-- distinguished from a short string.

create or replace function public.coupon_usage_import_exists(p_import_key text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_user integer;
begin
  v_user := public.app_user_id();
  if v_user is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = '28000';
  end if;

  if p_import_key is null or length(btrim(p_import_key)) < 8 then
    return false;
  end if;

  return exists (
    select 1
      from public.coupon_usage_imports i
     where i.user_id = v_user
       and i.import_key = btrim(p_import_key)
  );
end;
$$;

comment on function public.coupon_usage_import_exists(text) is
  'Whether the calling user already has this import key, for the offline queue. Answers a boolean only.';

revoke execute on function public.coupon_usage_import_exists(text) from public, anon;
grant execute on function public.coupon_usage_import_exists(text) to authenticated;
