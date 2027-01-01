-- The settle payload is only read by the flush that sends the batch, so a value
-- that is not an object would sit in the queue unnoticed until that flush tries
-- to apply it. Refuse it at the door instead.
--
-- Order matters: the constraint is added NOT VALID so the table is not locked
-- for a full scan while it goes in, then validated once the bad rows are gone.
-- Any row already holding a non-object can never be settled, so its descriptor
-- is cleared rather than the notification itself.
alter table public.notification_push_queue
  drop constraint if exists notification_push_queue_settle_object_chk;

update public.notification_push_queue
  set settle = null
  where settle is not null
    and jsonb_typeof(settle) <> 'object';

alter table public.notification_push_queue
  add constraint notification_push_queue_settle_object_chk
  check (settle is null or jsonb_typeof(settle) = 'object') not valid;

alter table public.notification_push_queue
  validate constraint notification_push_queue_settle_object_chk;
