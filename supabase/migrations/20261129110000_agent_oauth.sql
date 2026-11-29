-- Public OAuth clients never receive application JWTs or a service role credential.
create table public.agent_oauth_clients(
 id uuid primary key default gen_random_uuid(), name text not null check(length(name) between 1 and 100),
 redirect_uris text[] not null, created_at timestamptz not null default now()
);
create table public.agent_oauth_requests(
 id uuid primary key default gen_random_uuid(), client_id uuid not null references public.agent_oauth_clients(id) on delete cascade,
 redirect_uri text not null, challenge text not null, resource text not null, scopes text[] not null, state text,
 user_id integer references public.users(id) on delete cascade, approved_scopes text[], code_hash text unique,
 consent_at timestamptz, consumed_at timestamptz, expires_at timestamptz not null default now()+interval '10 minutes'
);
create table public.agent_oauth_limits(key_hash text primary key, window_at timestamptz not null default now(), count integer not null default 0);
alter table public.agent_oauth_clients enable row level security;
alter table public.agent_oauth_requests enable row level security;
alter table public.agent_oauth_limits enable row level security;
revoke all on public.agent_oauth_clients from public,anon,authenticated;
revoke all on public.agent_oauth_requests from public,anon,authenticated;
revoke all on public.agent_oauth_limits from public,anon,authenticated;
grant all on public.agent_oauth_clients to service_role;
grant all on public.agent_oauth_requests to service_role;
grant all on public.agent_oauth_limits to service_role;
create function public.agent_oauth_rate(p_key text) returns void language plpgsql security invoker set search_path=public,pg_temp as $$
declare r public.agent_oauth_limits;begin
 insert into public.agent_oauth_limits(key_hash)values(p_key)on conflict do nothing;
 select * into r from public.agent_oauth_limits where key_hash=p_key for update;
 if r.window_at>now()-interval '1 minute' and r.count>=30 then raise exception 'RATE_LIMITED';end if;
 update public.agent_oauth_limits set count=case when window_at<=now()-interval '1 minute' then 1 else count+1 end,
 window_at=case when window_at<=now()-interval '1 minute' then now() else window_at end where key_hash=p_key;
end $$;
create function public.exchange_agent_oauth(p_code_hash text,p_client uuid,p_redirect text,p_resource text,p_challenge text,p_token_hash text,p_prefix text)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare r public.agent_oauth_requests; k public.agent_connections; n text;begin
 select * into r from public.agent_oauth_requests where code_hash=p_code_hash for update;
 if not found or r.consumed_at is not null or r.user_id is null or r.consent_at is null or r.expires_at<=now()
 or r.client_id is distinct from p_client or r.redirect_uri is distinct from p_redirect or r.resource is distinct from p_resource or r.challenge is distinct from p_challenge
 or not exists(select 1 from public.users where id=r.user_id and not coalesce(is_deleted,false)) then raise exception 'invalid_grant';end if;
 select name into n from public.agent_oauth_clients where id=r.client_id;
 insert into public.agent_connections(user_id,label,token_hash,token_prefix,scopes,consent_version,expires_at)
 values(r.user_id,'OAuth: '||left(n,90),p_token_hash,p_prefix,r.approved_scopes,'coupon-agent-v1',now()+interval '1 hour')returning * into k;
 update public.agent_oauth_requests set consumed_at=now() where id=r.id;
 insert into public.agent_audit(user_id,connection_id,operation,outcome)values(r.user_id,k.id,'oauth.authorize','owner_confirmed');
 return jsonb_build_object('scope',array_to_string(k.scopes,' '),'expires_in',3600);
end $$;
revoke all on function public.agent_oauth_rate(text) from public,anon,authenticated;
revoke all on function public.exchange_agent_oauth(text,uuid,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.agent_oauth_rate(text) to service_role;
grant execute on function public.exchange_agent_oauth(text,uuid,text,text,text,text,text) to service_role;
select cron.schedule('agent-oauth-prune','23 3 * * *',$$delete from public.agent_oauth_requests where expires_at<now();delete from public.agent_oauth_clients where created_at<now()-interval '90 days';delete from public.agent_oauth_limits where window_at<now()-interval '1 day';$$);
