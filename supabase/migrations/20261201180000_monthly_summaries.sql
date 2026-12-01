-- Frozen monthly savings & recap snapshots per user (Asia/Jerusalem month "YYYY-MM").
create table if not exists public.monthly_summaries (
  id bigint generated always as identity primary key,
  user_id integer not null references public.users(id) on delete cascade,
  month text not null check (month ~ '^\d{4}-\d{2}$'),
  saved numeric not null default 0,
  gifts_used numeric not null default 0,
  lost_value numeric not null default 0,
  lost_count integer not null default 0,
  usage_count integer not null default 0,
  one_time_count integer not null default 0,
  missing_cost_count integer not null default 0,
  rescued_count integer not null default 0,
  top_company text,
  top_coupon_name text,
  previous_saved numeric not null default 0,
  definition_version integer not null default 1,
  computed_at timestamptz not null default now(),
  seen_at timestamptz,
  unique (user_id, month)
);

create index if not exists idx_monthly_summaries_user_month
  on public.monthly_summaries (user_id, month desc);

alter table public.monthly_summaries enable row level security;

revoke all on public.monthly_summaries from public, anon;
grant select, insert, update on public.monthly_summaries to authenticated;
grant usage, select on sequence public.monthly_summaries_id_seq to authenticated;
grant all on public.monthly_summaries to service_role;
grant usage, select on sequence public.monthly_summaries_id_seq to service_role;

create policy "Users can view their own monthly summaries"
  on public.monthly_summaries
  for select
  to authenticated
  using (
    user_id in (
      select id from public.users where auth_user_id = auth.uid()
    )
  );

create policy "Users can insert their own monthly summaries"
  on public.monthly_summaries
  for insert
  to authenticated
  with check (
    user_id in (
      select id from public.users where auth_user_id = auth.uid()
    )
  );

create policy "Users can update their own monthly summaries"
  on public.monthly_summaries
  for update
  to authenticated
  using (
    user_id in (
      select id from public.users where auth_user_id = auth.uid()
    )
  )
  with check (
    user_id in (
      select id from public.users where auth_user_id = auth.uid()
    )
  );
