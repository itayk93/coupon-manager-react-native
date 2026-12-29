-- Optional idempotency key for a coupon created from the offline queue.
--
-- A create that times out is retried, and the vault could not tell the retry from a
-- new coupon: the client's "look before repeating" guess could both duplicate a
-- coupon and swallow a legitimate second identical one. The key makes it exact.
--
-- Additive: the column is nullable, existing rows keep NULL, and callers that send no
-- key behave exactly as before. The partial unique index only covers rows that have
-- one, so it cannot collide with existing data.

alter table public.coupon add column if not exists client_op_key text;

create unique index if not exists coupon_user_client_op_key
  on public.coupon (user_id, client_op_key)
  where client_op_key is not null;
