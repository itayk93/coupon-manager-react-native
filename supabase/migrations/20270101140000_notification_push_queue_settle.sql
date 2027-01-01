-- The expiry job now sends through the batch queue, so the queue has to carry
-- the ledger rows that delivery settles.
--
-- send-expiry-alerts records delivery per coupon in coupon_alerts: a claim is
-- 'pending' until the push actually goes out, then 'sent', or the row is
-- dropped so the next hourly run retries it. Once the send happens in a flush
-- (a different moment, and possibly a different invocation), the ledger can no
-- longer be settled by the sender. So the queue row carries what to settle, and
-- the flush does it with the same two outcomes as before.

alter table public.notification_push_queue
  add column if not exists settle jsonb;

comment on column public.notification_push_queue.settle is
  'Ledger rows to settle when this batch is sent, e.g. {"table":"coupon_alerts","coupon_ids":[1,2],"window_days":3,"channel":"push"}. Null when the notification keeps no delivery ledger.';
