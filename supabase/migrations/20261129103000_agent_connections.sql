-- Separate from legacy main-admin read keys. No automatic grants/backfill.
create table public.agent_connections (
 id uuid primary key default gen_random_uuid(), user_id integer not null references public.users(id) on delete cascade,
 label text not null check(length(label) between 1 and 100), token_hash text not null unique,
 token_prefix text not null, scopes text[] not null default array['wallet.read'],
 consent_version text not null, created_at timestamptz not null default now(),
 expires_at timestamptz not null, revoked_at timestamptz, last_used_at timestamptz,
 window_at timestamptz not null default now(), request_count integer not null default 0
);
create table public.agent_actions (
 id uuid primary key default gen_random_uuid(), connection_id uuid not null references public.agent_connections(id) on delete cascade,
 user_id integer not null references public.users(id) on delete cascade,
 idempotency_key text not null check(length(idempotency_key) between 8 and 128),
 action text not null, payload_encrypted text not null,
 state text not null default 'pending' check(state in ('pending','processing','completed','rejected','failed','indeterminate')),
 receipt_encrypted text, created_at timestamptz not null default now(), expires_at timestamptz not null default now()+interval '24 hours',
 approved_at timestamptz, completed_at timestamptz,
 unique(connection_id,idempotency_key)
);
create table public.agent_audit (
 id bigint generated always as identity primary key, user_id integer not null references public.users(id) on delete cascade,
 connection_id uuid references public.agent_connections(id) on delete cascade,
 action_id uuid references public.agent_actions(id) on delete set null,
 operation text not null, outcome text not null, created_at timestamptz not null default now()
);
alter table public.agent_connections enable row level security;
alter table public.agent_actions enable row level security;
alter table public.agent_audit enable row level security;
revoke all on public.agent_connections from public,anon,authenticated;
revoke all on public.agent_actions from public,anon,authenticated;
revoke all on public.agent_audit from public,anon,authenticated;
grant all on public.agent_connections to service_role;
grant all on public.agent_actions to service_role;
grant all on public.agent_audit to service_role;
grant usage, select on sequence public.agent_audit_id_seq to service_role;
-- Called only by the server, rate limit under a row lock, recheck revocation on every call.
create function public.authenticate_agent_connection(p_hash text)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare k public.agent_connections; begin
 select c.* into k from public.agent_connections c join public.users u on u.id=c.user_id
 where c.token_hash=p_hash and c.revoked_at is null and c.expires_at>now() and not coalesce(u.is_deleted,false) for update of c;
 if not found then raise exception 'INVALID_CONNECTION' using errcode='28000'; end if;
 if k.window_at>now()-interval '1 minute' and k.request_count>=60 then raise exception 'RATE_LIMITED'; end if;
 update public.agent_connections set last_used_at=now(),
 request_count=case when window_at<=now()-interval '1 minute' then 1 else request_count+1 end,
 window_at=case when window_at<=now()-interval '1 minute' then now() else window_at end where id=k.id;
 return to_jsonb(k)-'token_hash'; end $$;
revoke all on function public.authenticate_agent_connection(text) from public,anon,authenticated;
grant execute on function public.authenticate_agent_connection(text) to service_role;
-- Owner-approval claim and revocation share a connection row lock. Expiry is checked here,
-- not trusted from an earlier UI read. Retries cannot execute the action a second time.
create function public.claim_agent_action(p_id uuid,p_user integer)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare a public.agent_actions; k public.agent_connections; begin
 select * into a from public.agent_actions where id=p_id and user_id=p_user;
 if not found then raise exception 'NOT_FOUND'; end if;
 select * into k from public.agent_connections where id=a.connection_id and user_id=p_user for update;
 if not found or k.revoked_at is not null or k.expires_at<=now() then raise exception 'CONNECTION_REVOKED'; end if;
 select * into a from public.agent_actions where id=p_id and user_id=p_user for update;
 if a.expires_at<=now() or a.state<>'pending' then raise exception 'ACTION_NOT_PENDING'; end if;
 update public.agent_actions set state='processing',approved_at=now() where id=a.id;
 return to_jsonb(a); end $$;
revoke all on function public.claim_agent_action(uuid,integer) from public,anon,authenticated;
grant execute on function public.claim_agent_action(uuid,integer) to service_role;
-- Exposed only to service_role; use bounded scheduled maintenance from server/UI calls.
create function public.prune_agent_data() returns void language sql security invoker set search_path=public,pg_temp as $$
 delete from public.agent_actions where expires_at<now()-interval '1 day';
 delete from public.agent_audit where created_at<now()-interval '90 days';
$$;
revoke all on function public.prune_agent_data() from public,anon,authenticated;
grant execute on function public.prune_agent_data() to service_role;
-- Purge expired proposal/receipt payloads daily. No plaintext request bodies in audit.
select cron.schedule('agent-data-prune','17 3 * * *','select public.prune_agent_data();');
