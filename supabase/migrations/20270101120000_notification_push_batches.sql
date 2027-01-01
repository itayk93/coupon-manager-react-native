-- Notifications that go out together buzz once.
--
-- On the first of a month two things happen in the same minute: the month's
-- summary is ready and a coupon finishes. Each one used to call the push
-- transport on its own, so a phone that had been quiet all week got two banners
-- a second apart, both saying "open the app". The banner is not the message —
-- the app is — so what should arrive is the batch: one push that says something
-- came in, and a screen behind it that shows what.
--
-- The queue below is that batch. A sender writes its line here and asks for a
-- flush a few seconds later; anything that arrived in the meantime is claimed
-- by the same flush and leaves as one banner. The claim is an UPDATE ... WHERE
-- claimed_at IS NULL, so two flushes racing for the same user cannot both send:
-- the loser's update matches nothing and it stays quiet.
--
-- Rows are deleted once their batch is sent. This is a short-lived handoff, not
-- a second copy of the feed — `notifications` remains the record.

create table if not exists public.notification_push_queue (
  id bigserial primary key,
  user_id bigint not null references public.users (id) on delete cascade,
  -- The kind, so the batch can lead with the most urgent line (an expiry beats
  -- a milestone) and the banner can carry the matching Kuponi face.
  type text not null,
  title text not null,
  body text not null,
  link text,
  tag text,
  icon_key text,
  created_at timestamptz not null default now(),
  -- Set by the flush that took the row. Null means "waiting for its batch".
  claimed_at timestamptz
);

-- The flush asks one question — this user's unclaimed rows — and asks it on
-- every notification that goes out.
create index if not exists notification_push_queue_pending_idx
  on public.notification_push_queue (user_id, created_at)
  where claimed_at is null;

alter table public.notification_push_queue enable row level security;

-- Written and read only by the functions that send. A client that could write
-- here could put words in a banner it did not earn, or silence its own.
revoke all on public.notification_push_queue from anon, authenticated;
grant select, insert, update, delete on public.notification_push_queue to service_role;
grant usage, select on sequence public.notification_push_queue_id_seq to service_role;
