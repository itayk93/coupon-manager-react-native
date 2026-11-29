-- One explicit purchase, many coupons, one transaction and one durable receipt.
-- Never infer a common purchase from nearby timestamps or a company name.
create table public.coupon_purchases (
 id uuid primary key, user_id integer not null references public.users(id) on delete cascade,
 place_name text not null, place_address text not null, occurred_at timestamptz not null,
 request jsonb not null, receipt jsonb not null, notification_id integer references public.notifications(id) on delete set null,
 created_at timestamptz not null default now()
);
alter table public.coupon_purchases enable row level security;
create policy coupon_purchases_own_select on public.coupon_purchases for select to authenticated using(user_id=public.app_user_id());
grant select on public.coupon_purchases to authenticated;
grant all on public.coupon_purchases to service_role;
revoke all on public.coupon_purchases from anon;
alter table public.coupon_usage add column purchase_id uuid references public.coupon_purchases(id) on delete set null;
create function public.record_coupon_purchase(p_purchase_id uuid,p_items jsonb,p_place_name text,p_place_address text,p_timestamp timestamptz default null)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
 v_user integer:=public.app_user_id(); v_prior public.coupon_purchases; v_item jsonb; v_coupon public.coupon;
 v_amount numeric; v_expected numeric; v_credits numeric; v_debits numeric; v_ledger_used numeric; v_total numeric:=0; v_receipt jsonb:='[]'; v_request jsonb;
 v_id integer; v_count integer; v_notification integer; v_when timestamptz:=coalesce(p_timestamp,now());
begin
 if v_user is null then raise exception 'NOT_AUTHENTICATED' using errcode='28000'; end if;
 if p_purchase_id is null or p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items) not between 1 and 50
 or length(btrim(coalesce(p_place_name,''))) not between 1 and 200 or length(btrim(coalesce(p_place_address,''))) not between 1 and 500 then raise exception 'INVALID_PURCHASE'; end if;
 if p_timestamp is not null and not isfinite(p_timestamp) then raise exception 'INVALID_TIMESTAMP'; end if;
 if exists(select 1 from jsonb_array_elements(p_items)x where jsonb_typeof(x)<>'object' or not(x ?& array['coupon_id','amount','expected_used']) or (x-array['coupon_id','amount','expected_used'])<>'{}'::jsonb or jsonb_typeof(x->'coupon_id')<>'number' or jsonb_typeof(x->'amount')<>'number' or jsonb_typeof(x->'expected_used')<>'number') then raise exception 'INVALID_PURCHASE_ITEMS';end if;
 v_request:=jsonb_build_object('items',p_items,'place_name',p_place_name,'place_address',p_place_address,'timestamp',p_timestamp);
 -- Serializes the same explicit purchase before coupon locks, including replay after network loss.
 perform pg_advisory_xact_lock(hashtextextended(v_user::text||':'||p_purchase_id::text,0));
 select * into v_prior from public.coupon_purchases where id=p_purchase_id;
 if found then
  if v_prior.user_id<>v_user then raise exception 'PURCHASE_CONFLICT'; end if;
  if v_prior.request<>v_request then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
  return v_prior.receipt;
 end if;
 select count(distinct (x->>'coupon_id')::integer) into v_count from jsonb_array_elements(p_items)x;
 if v_count<>jsonb_array_length(p_items) then raise exception 'DUPLICATE_COUPON'; end if;
 -- Stable locking order prevents two cross-coupon purchases deadlocking.
 perform c.id from public.coupon c where c.id in(select(x->>'coupon_id')::integer from jsonb_array_elements(p_items)x) order by c.id for update;
 for v_item in select value from jsonb_array_elements(p_items) order by(value->>'coupon_id')::integer loop
  v_id:=(v_item->>'coupon_id')::integer;v_amount:=(v_item->>'amount')::numeric;v_expected:=(v_item->>'expected_used')::numeric;
  if v_id is null or v_id<=0 or v_amount is null or v_amount<=0 or v_amount in ('NaN'::numeric,'Infinity'::numeric,'-Infinity'::numeric) or v_expected is null or v_expected<0 or v_expected in ('NaN'::numeric,'Infinity'::numeric,'-Infinity'::numeric) then raise exception 'INVALID_AMOUNT'; end if;
  select * into v_coupon from public.coupon where id=v_id and user_id=v_user and deleted_at is null;
  if not found then raise exception 'COUPON_NOT_FOUND' using errcode='42501'; end if;
  if v_coupon.status not in ('פעיל') and v_coupon.status is not null then raise exception 'COUPON_NOT_ACTIVE'; end if;
  -- Use ledger projection as a safety floor. Hidden provider audit rows are not spending.
  -- Exact source-verified mirror exclusions match the client projection, never fuzzy-dedupe.
  with ledger as (
   select -abs(coalesce(u.used_amount,0))::numeric amount from public.coupon_usage u where u.coupon_id=v_id
    and lower(coalesce(nullif(u.details,''),u.action,'')) not like '%multipass daily flow%'
    and lower(coalesce(nullif(u.details,''),u.action,'')) not like '%multipass ci flow%'
   union all
   select (coalesce(t.recharge_amount,0)-coalesce(t.usage_amount,0))::numeric from public.coupon_transaction t where t.coupon_id=v_id
    and lower(coalesce(nullif(t.location,''),t.source,'')) not like '%multipass daily flow%'
    and lower(coalesce(nullif(t.location,''),t.source,'')) not like '%multipass ci flow%'
    and not (v_id=600 and t.source='Multipass' and exists(
      select 1 from(values
       (1757,1762,'max_ref_1762116515_0','buyme_ref_c9ddc2eb6b5afbe6','2025-11-01T22:21:00'::timestamp,376::float8,0::float8),
       (1758,1763,'max_ref_1762116515_1','buyme_ref_610a5d4f5f730040','2025-07-03T10:21:00'::timestamp,12::float8,0::float8),
       (1759,1764,'max_ref_1762116515_2','buyme_ref_c1652dc7432f9bd3','2025-04-09T00:00:00'::timestamp,0::float8,400::float8)
      )m(mid,cid,mref,cref,stamp,usage,recharge)
      join public.coupon_transaction c on c.id=m.cid and c.coupon_id=600 and c.source='BuyMe' and c.reference_number=m.cref
       and c.transaction_date=m.stamp and c.usage_amount=m.usage and c.recharge_amount=m.recharge
      where t.id=m.mid and t.reference_number=m.mref and t.transaction_date=m.stamp and t.usage_amount=m.usage and t.recharge_amount=m.recharge))
  ) select coalesce(sum(greatest(amount,0)),0),coalesce(sum(greatest(-amount,0)),0) into v_credits,v_debits from ledger;
  v_ledger_used:=greatest(coalesce(v_coupon.used_value,0),least(v_coupon.value,greatest(0,case when v_credits>0 then v_coupon.value-v_credits+v_debits else v_debits end)));
  if abs(v_ledger_used-v_expected)>0.009 then raise exception 'BALANCE_CHANGED_REVIEW_AGAIN'; end if;
  if v_coupon.value is null or v_coupon.value in ('NaN'::float8,'Infinity'::float8,'-Infinity'::float8) or v_amount>v_coupon.value::numeric-v_ledger_used+0.001 then raise exception 'INSUFFICIENT_COUPON_BALANCE'; end if;
  v_total:=v_total+v_amount;
  v_receipt:=v_receipt||jsonb_build_array(jsonb_build_object('coupon_id',v_id,'company',v_coupon.company,'amount',v_amount,'previous_used',v_ledger_used,'new_used',v_ledger_used+v_amount,'remaining',greatest(0,v_coupon.value::numeric-v_ledger_used-v_amount)));
 end loop;
 insert into public.coupon_purchases(id,user_id,place_name,place_address,occurred_at,request,receipt)
 values(p_purchase_id,v_user,btrim(p_place_name),btrim(p_place_address),v_when,v_request,'{}');
 for v_item in select value from jsonb_array_elements(v_receipt) loop
  v_id:=(v_item->>'coupon_id')::integer;v_amount:=(v_item->>'amount')::numeric;
  insert into public.coupon_usage(coupon_id,used_amount,action,details,place_name,place_address,timestamp,purchase_id)
  values(v_id,v_amount,'usage','רכישה משותפת',btrim(p_place_name),btrim(p_place_address),v_when at time zone 'utc',p_purchase_id);
  update public.coupon set used_value=(v_item->>'new_used')::double precision,
   status=case when(value-coalesce((v_item->>'new_used')::double precision,0))<=0.009 then 'נוצל' else 'פעיל' end where id=v_id and user_id=v_user;
 end loop;
 -- One notification links the complete receipt. Never one notification per coupon.
 if not exists(select 1 from public.notification_preferences where user_id=v_user and (in_app=false or type_channels->'purchase_recorded'->>'in_app'='false')) then
  insert into public.notifications(user_id,title,message,type,link,timestamp,shown,viewed,hide_from_view)
  values(v_user,'הרכישה עודכנה',format('מומשו %s ₪ באמצעות %s קופונים ב%s',v_total,jsonb_array_length(p_items),btrim(p_place_name)),'purchase_recorded','/purchase/'||p_purchase_id,now() at time zone 'utc',false,false,false) returning id into v_notification;
 end if;
 v_receipt:=jsonb_build_object('purchase_id',p_purchase_id,'place_name',btrim(p_place_name),'place_address',btrim(p_place_address),'occurred_at',v_when,'total',v_total,'items',v_receipt,'notification_id',v_notification);
 update public.coupon_purchases set receipt=v_receipt,notification_id=v_notification where id=p_purchase_id and user_id=v_user;
 return v_receipt;
end $$;
revoke all on function public.record_coupon_purchase(uuid,jsonb,text,text,timestamptz) from public,anon;
grant execute on function public.record_coupon_purchase(uuid,jsonb,text,text,timestamptz) to authenticated;
