-- Two sharing findings of the 2026-12-31 review, both in the accept path.
--
-- 1. An open link is a coupon_shares row whose shared_with_user_id is NULL.
--    The guard read `v_share.shared_with_user_id <> v_user`, which is NULL for
--    such a row, so `not found or NULL` never raised: any signed-in account
--    that knew a share id could decline a pending link (killing the link and
--    its sale) or accept it as a shared coupon bound to nobody, which burns
--    the link. IS DISTINCT FROM makes the comparison true for NULL. Only the
--    owner-change trigger stood between a stranger and a transferred coupon.
--    A transferred share now also clears coupon.sale_id, so the buyer's coupon
--    does not carry the seller's completed sale.
--
-- 2. A transfer revoked the coupon's other shares but left their sales
--    pending. Only one sale per coupon may be pending or completed, so the new
--    owner could not record a sale of their own.

create or replace function public.respond_to_coupon_share(p_share_id integer, p_accept boolean)
 returns table(share_id integer, new_status text, coupon_id integer, share_type text)
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare v_user integer; v_share public.coupon_shares%rowtype;
begin
  v_user := public.app_user_id();
  if v_user is null then raise exception 'NOT_AUTHENTICATED' using errcode = '28000'; end if;
  select * into v_share from public.coupon_shares where id = p_share_id for update;
  if not found or v_share.shared_with_user_id is distinct from v_user then
    raise exception 'SHARE_NOT_FOUND' using errcode = '42501';
  end if;
  if v_share.status <> 'pending' or v_share.share_expires_at <= now() then
    raise exception 'SHARE_NOT_PENDING' using errcode = '22023';
  end if;
  if not p_accept then
    update public.coupon_shares set status='declined' where id=p_share_id;
    if v_share.sale_id is not null then
      update public.coupon_sales set status='declined',updated_at=now()
        where id=v_share.sale_id and status='pending';
      update public.coupon set sale_id=null
        where id=v_share.coupon_id and sale_id=v_share.sale_id;
    end if;
    return query select v_share.id,'declined'::text,v_share.coupon_id,v_share.share_type; return;
  end if;
  perform 1 from public.coupon where id=v_share.coupon_id and user_id=v_share.shared_by_user_id and deleted_at is null for update;
  if not found then raise exception 'COUPON_NOT_FOUND' using errcode = '42501'; end if;
  if v_share.share_type='transfer' then
    -- Automatic balance updates belong to the previous owner's account, and the
    -- sale pointer belongs to the seller's ledger, not to the new owner.
    update public.coupon set user_id=v_user,auto_update=false,auto_download_details=null,sale_id=null,
      status=case when used_value>=value then 'נוצל' else 'פעיל' end where id=v_share.coupon_id;
    update public.coupon_shares set status='transferred',accepted_at=now() where id=p_share_id;
    if v_share.sale_id is not null then
      update public.coupon_sales set status='completed',buyer_user_id=v_user,sold_at=now(),updated_at=now() where id=v_share.sale_id;
    end if;
    -- Qualified: coupon_id is also one of this function's output columns. The
    -- sales of the shares revoked here are cancelled in the same statement, so
    -- the new owner is not left holding a coupon nobody can sell.
    with revoked as (
      update public.coupon_shares s set status='revoked',revoked_at=now()
        where s.coupon_id=v_share.coupon_id and s.id<>p_share_id and s.status in ('pending','accepted')
        returning s.sale_id
    )
    update public.coupon_sales c set status='cancelled',updated_at=now()
      from revoked r where c.id=r.sale_id and c.status='pending';
    return query select v_share.id,'transferred'::text,v_share.coupon_id,v_share.share_type;
  else
    update public.coupon_shares set status='accepted',accepted_at=now() where id=p_share_id;
    return query select v_share.id,'accepted'::text,v_share.coupon_id,v_share.share_type;
  end if;
end $function$;

-- Sales left pending by a share that is already dead. Nothing can complete
-- them, and they block both a new sale and the coupon's next transfer.
update public.coupon_sales c set status='cancelled', updated_at=now()
  from public.coupon_shares s
 where s.sale_id=c.id and c.status='pending'
   and (s.status='revoked' or (s.status='pending' and s.share_expires_at<=now()));

-- What the first finding could have left behind: a link claimed by nobody.
-- select * from public.coupon_shares
--  where status='accepted' and shared_with_user_id is null;
