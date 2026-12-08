-- Allow customers to cancel an active return/refund request before the item is received.
-- Rejected and customer-cancelled requests are terminal and do not block a new request
-- within the existing 72-hour return window.

begin;

alter table public.return_requests
  drop constraint if exists return_requests_status_check;

alter table public.return_requests
  add constraint return_requests_status_check
  check (status in ('pending','approved','rejected','cancelled','return_selected','received','refunded'));

drop index if exists public.lnr_one_active_return_per_item;
create unique index lnr_one_active_return_per_item
  on public.return_requests(order_item_id)
  where status not in ('rejected','cancelled');

drop index if exists public.lnr_one_active_build_return;
create unique index lnr_one_active_build_return
  on public.return_requests(order_id)
  where return_scope = 'build' and status not in ('rejected','cancelled');

create or replace function public.lnr_submit_return(
  p_user uuid,
  p_item uuid,
  p_id uuid,
  p_reason text,
  p_assets uuid[]
)
returns jsonb
language plpgsql
set search_path = public, pg_temp
as $$
declare
  cid uuid;
  o public.orders%rowtype;
  i public.order_items%rowtype;
  r public.return_requests%rowtype;
  asset uuid;
  e public.return_evidence%rowtype;
begin
  cid := public.lnr_return_customer(p_user);
  p_item := public.lnr_return_target(p_user, p_item);

  select * into i from public.order_items where id = p_item for update;
  select * into o from public.orders where id = i.order_id and customer_id = cid for update;
  if o.id is null then
    raise exception 'Order item not available.';
  end if;

  select * into r from public.return_requests where id = p_id;
  if found then
    if r.customer_id <> cid or r.order_item_id <> p_item then
      raise exception 'Request reference is not available.';
    end if;
    return to_jsonb(r);
  end if;

  if o.status <> 'completed' or o.completed_at is null
     or clock_timestamp() < o.completed_at
     or clock_timestamp() >= o.completed_at + interval '3 days' then
    raise exception 'Return requests must be submitted within three days of delivery.';
  end if;

  if p_id is null or p_reason is null
     or char_length(btrim(p_reason)) not between 10 and 2000 then
    raise exception 'Explain the reason using 10 to 2000 characters.';
  end if;

  if exists (
    select 1 from public.return_requests
     where order_id = o.id
       and (o.custom_build_id is not null or order_item_id = i.id)
       and status not in ('rejected','cancelled')
  ) then
    raise exception 'This item already has a return/refund request.';
  end if;

  if coalesce(array_length(p_assets, 1), 0) not between 1 and 3
     or (select count(distinct x) from unnest(p_assets) x) <> array_length(p_assets, 1) then
    raise exception 'Attach one to three photos or videos.';
  end if;

  foreach asset in array p_assets loop
    select * into e from public.return_evidence where id = asset for update;
    if e.id is null or e.customer_id <> cid or e.order_item_id <> i.id or e.request_id is not null then
      raise exception 'One of the evidence files is not available.';
    end if;
    if not exists (
      select 1 from storage.objects s
       where s.bucket_id = 'return-evidence'
         and s.name = e.object_path
         and (s.metadata->>'size')::bigint = e.byte_size
         and s.metadata->>'mimetype' = e.mime_type
    ) then
      raise exception 'An evidence upload is incomplete. Please retry the upload.';
    end if;
  end loop;

  insert into public.return_requests(id,order_id,order_item_id,customer_id,reason,return_scope)
  values (p_id,o.id,i.id,cid,btrim(p_reason),case when o.custom_build_id is not null then 'build' else 'item' end)
  returning * into r;

  update public.return_evidence set request_id = r.id where id = any(p_assets);
  insert into public.return_request_events(request_id,actor_id,actor_role,status,note)
  values (r.id,p_user,'customer','pending','Request submitted for admin review.');

  return to_jsonb(r);
end;
$$;

create or replace function public.lnr_customer_cancel_return(
  p_user uuid,
  p_request uuid
)
returns jsonb
language plpgsql
set search_path = public, pg_temp
as $$
declare
  cid uuid;
  r public.return_requests%rowtype;
begin
  cid := public.lnr_return_customer(p_user);

  select * into r
    from public.return_requests
   where id = p_request
     and customer_id = cid
   for update;

  if r.id is null then
    raise exception 'Return/refund request not found.';
  end if;

  if r.status not in ('pending','approved','return_selected') then
    raise exception 'This request can no longer be cancelled. Contact LNR for assistance.';
  end if;

  update public.return_requests
     set status = 'cancelled',
         updated_at = clock_timestamp()
   where id = r.id
   returning * into r;

  insert into public.return_request_events(request_id,actor_id,actor_role,status,note)
  values (r.id,p_user,'customer','cancelled','Cancelled by customer.');

  return to_jsonb(r);
end;
$$;

revoke all on function public.lnr_customer_cancel_return(uuid,uuid) from public, anon, authenticated;
grant execute on function public.lnr_customer_cancel_return(uuid,uuid) to service_role;

commit;
