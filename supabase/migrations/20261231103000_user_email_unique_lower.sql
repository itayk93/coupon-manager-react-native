-- One live application row per address, enforced where the address is stored.
--
-- Nothing stops two rows sharing an address today: every match is made in code,
-- and the code has to cope with whatever it finds. send-password-reset and
-- legacy-login now do (supabase/functions/_shared/appUserLookup.ts reads a list
-- and picks one deterministically instead of throwing on a duplicate), but that
-- is the symptom. The cause is that public.users.email carries no uniqueness at
-- all, and rows are written with whatever capitalisation and padding the caller
-- happened to send.
--
-- THIS MIGRATION IS NOT APPLIED. It is written here so the change can be
-- reviewed and run deliberately, because it cannot run while duplicates exist:
-- the block below refuses and prints them rather than deleting anything.
--
-- What applying it requires:
--   1. Run it once, read the duplicate report it raises, and decide per address
--      which row is the account (the live one, the one with an auth_user_id,
--      the older one).
--   2. Merge or re-address the others first. Nothing here deletes a row.
--   3. Run it in a quiet window. CREATE INDEX locks public.users against writes
--      for its duration — milliseconds on a table this size, but not zero.
--      CREATE INDEX CONCURRENTLY cannot be used inside a migration transaction.
--   4. Only then can the lookups be simplified. An expression index on
--      lower(btrim(email)) is used only by a query that matches the same
--      expression, so the code would have to query lower(btrim(email)) — or a
--      generated, indexed email_normalized column — instead of `email = $1`.
--      Until that happens, the case-insensitive fallback in appUserLookup stays.
--
-- The index is partial: a soft-deleted row keeps its address, and the person
-- who owned it may register again. Two live rows for one address is the state
-- that must not exist.

do $$
declare
  duplicate_report text;
begin
  select string_agg(format('%s (%s rows: ids %s)', address, row_count, ids), E'\n')
    into duplicate_report
  from (
    select lower(btrim(email)) as address,
           count(*) as row_count,
           string_agg(id::text, ',' order by id) as ids
    from public.users
    group by 1
    having count(*) > 1
  ) duplicates;

  if duplicate_report is not null then
    raise exception 'public.users holds duplicate addresses; resolve them before this migration: %', duplicate_report;
  end if;
end
$$;

create unique index if not exists users_email_lower_live_unique
  on public.users (lower(btrim(email)))
  where coalesce(is_deleted, false) = false;

comment on index public.users_email_lower_live_unique is
  'One live account per address, case- and whitespace-insensitive. See migration 20261231103000_user_email_unique_lower.sql.';
