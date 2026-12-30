-- Retire the legacy (Werkzeug) password the moment Supabase Auth owns one.
--
-- public.users.password is a hash from the Flask era. Supabase Auth is the only
-- thing that can change a password now, and it writes auth.users — never this
-- column. So a password reset changed the Auth password and left the old one
-- working: signInLegacy() falls back to legacy-login, which checked the stale
-- hash and minted a fresh session for it. Anyone holding the old password kept
-- their access after the owner "reset" it.
--
-- Backwards compatible on purpose: an account whose only credential is still the
-- legacy hash keeps that hash and keeps signing in exactly as before. Nothing is
-- cleared on the path that creates an Auth row for a legacy login, because the
-- password on that row is a random value nobody knows.
--
-- Apply this to the hosted project (it is not applied by the change that adds
-- this file). Until it runs, a reset keeps leaving the old password usable.

-- ---------------------------------------------------------------------------
-- 1. Clear the legacy hash whenever Auth sets or changes a password.
--
--    Confirmed rows only: send-verification-code rotates the password on an
--    unconfirmed sign-up before it mails the code, and without that condition a
--    stranger could retire any legacy account's password just by asking for a
--    code on its address. Confirming an address needs the mailbox, which is the
--    same proof the legacy account holder already has.
-- ---------------------------------------------------------------------------
create or replace function public.retire_legacy_password()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.users
     set password = null
   where auth_user_id = new.id
     and password is not null;
  return null;
end;
$$;

comment on function public.retire_legacy_password() is
  'Drops the legacy Werkzeug hash once Supabase Auth owns the account password.';

drop trigger if exists retire_legacy_password on auth.users;
create trigger retire_legacy_password
  after update of encrypted_password on auth.users
  for each row
  when (new.encrypted_password is distinct from old.encrypted_password
        and new.email_confirmed_at is not null)
  execute function public.retire_legacy_password();

-- ---------------------------------------------------------------------------
-- 2. Exact lookup of the Auth user for an address, for the service role only.
--
--    The admin list API has no filter and the session code used to stop after
--    the first 1,000 users, so an account past that was simply never found.
-- ---------------------------------------------------------------------------
create or replace function public.auth_user_id_by_email(p_email text)
returns uuid
language sql
stable
security definer
set search_path = public, auth, pg_temp
as $$
  select u.id
  from auth.users u
  where lower(u.email) = lower(p_email)
  limit 1
$$;

revoke execute on function public.auth_user_id_by_email(text) from public, anon, authenticated;
grant execute on function public.auth_user_id_by_email(text) to service_role;

comment on function public.auth_user_id_by_email(text) is
  'Resolves one auth.users id by address for the edge functions. Service role only.';

-- ---------------------------------------------------------------------------
-- What this does not repair: accounts that already reset a password while the
-- hash was still being checked. There is no way to tell their Auth password
-- (a real one, chosen by the owner) from the random value this project writes
-- when it creates a row, so nothing is cleared in bulk. Those accounts are
-- found with:
--
--   select u.id, u.email
--   from public.users u
--   join auth.users a on a.id = u.auth_user_id
--   where u.password is not null;
--
-- and the ones that have reset since can have u.password cleared by hand.
-- ---------------------------------------------------------------------------
