-- Order fulfillment stage tracking for customer-visible progress.
begin;

alter table public.orders
  add column if not exists fulfillment_stage text not null default 'order_placed';

alter table public.orders drop constraint if exists orders_fulfillment_stage_check;
alter table public.orders add constraint orders_fulfillment_stage_check
  check (fulfillment_stage in (
    'order_placed','to_pack','packing','ready_for_dispatch','out_for_delivery',
    'parts_preparation','assembly','quality_check','delivered','cancelled'
  ));

create table if not exists public.order_fulfillment_history (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  stage text not null,
  note text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint order_fulfillment_history_note_length check (note is null or length(note) <= 1000)
);
create index if not exists order_fulfillment_history_order_created_idx
  on public.order_fulfillment_history(order_id, created_at);

alter table public.order_fulfillment_history enable row level security;
drop policy if exists order_fulfillment_history_customer_read on public.order_fulfillment_history;
create policy order_fulfillment_history_customer_read
  on public.order_fulfillment_history for select to authenticated
  using (exists (
    select 1 from public.orders o
    join public.customers c on c.id=o.customer_id
    where o.id=order_fulfillment_history.order_id and c.auth_user_id=auth.uid()
  ));
grant select on public.order_fulfillment_history to authenticated;
grant all on public.order_fulfillment_history to service_role;

-- Preserve a useful starting stage for orders that were already approved.
update public.orders
set fulfillment_stage = case when custom_build_id is not null then 'parts_preparation' else 'to_pack' end
where status='shipping' and fulfillment_stage='order_placed';
update public.orders set fulfillment_stage='delivered' where status='completed' and fulfillment_stage='order_placed';
update public.orders set fulfillment_stage='cancelled' where status='cancelled' and fulfillment_stage='order_placed';

insert into public.order_fulfillment_history(order_id,stage,note,created_at)
select o.id,o.fulfillment_stage,case when o.status='pending' then 'Order placed' else 'Existing order status' end,o.created_at
from public.orders o
where not exists(select 1 from public.order_fulfillment_history h where h.order_id=o.id);

create or replace function public.lnr_sync_order_fulfillment_stage()
returns trigger language plpgsql set search_path=public,pg_temp as $$
begin
  if new.status is distinct from old.status then
    if new.status='shipping' and old.status='pending' and new.fulfillment_stage='order_placed' then
      new.fulfillment_stage := case when new.custom_build_id is not null then 'parts_preparation' else 'to_pack' end;
    elsif new.status='completed' then
      new.fulfillment_stage := 'delivered';
    elsif new.status='cancelled' then
      new.fulfillment_stage := 'cancelled';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists lnr_sync_order_fulfillment_stage on public.orders;
create trigger lnr_sync_order_fulfillment_stage
before update of status on public.orders
for each row execute function public.lnr_sync_order_fulfillment_stage();

create or replace function public.lnr_record_order_fulfillment_stage()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare stage_title text;
begin
  if tg_op='INSERT' then
    insert into public.order_fulfillment_history(order_id,stage,note)
    values(new.id,new.fulfillment_stage,'Order placed');
    return new;
  end if;
  if new.fulfillment_stage is distinct from old.fulfillment_stage then
    insert into public.order_fulfillment_history(order_id,stage,note)
    values(new.id,new.fulfillment_stage,'');
    stage_title := case new.fulfillment_stage
      when 'to_pack' then 'Order approved'
      when 'packing' then 'Your order is being packed'
      when 'ready_for_dispatch' then 'Your order is ready for dispatch'
      when 'out_for_delivery' then 'Your order is out for delivery'
      when 'parts_preparation' then 'Custom build parts are being prepared'
      when 'assembly' then 'Your custom bike is being assembled'
      when 'quality_check' then 'Your custom bike is undergoing quality checks'
      when 'delivered' then 'Your order has been delivered'
      when 'cancelled' then 'Your order was cancelled'
      else 'Your order was updated'
    end;
    if new.customer_id is not null and new.fulfillment_stage not in ('delivered','cancelled','to_pack','parts_preparation') then
      insert into public.customer_notifications(customer_id,section,notification_type,title,message,href,order_id)
      values(new.customer_id,'orders','order_fulfillment_update',stage_title,
        'Tracking for order '||new.order_number||' has moved to a new stage.',
        '/profile?tab=orders',new.id);
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists orders_record_fulfillment_stage on public.orders;
create trigger orders_record_fulfillment_stage
after insert or update on public.orders
for each row execute function public.lnr_record_order_fulfillment_stage();

create or replace function public.lnr_advance_order_fulfillment(
  p_order uuid, p_stage text, p_admin uuid, p_note text default null
) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare o public.orders%rowtype; expected text;
begin
  if p_admin is null or not public.lnr_is_admin(p_admin) then
    raise exception 'Administrator access required.';
  end if;
  if p_note is not null and length(p_note)>1000 then raise exception 'Tracking note must be 1,000 characters or fewer.'; end if;
  select * into o from public.orders where id=p_order for update;
  if o.id is null then raise exception 'Order not found.'; end if;
  if o.status<>'shipping' then raise exception 'Only approved orders can be moved through fulfillment.'; end if;
  if o.payment_method='gcash' and o.payment_status<>'paid' then raise exception 'Verify GCash payment before preparing this order.'; end if;
  expected := case o.fulfillment_stage
    when 'to_pack' then 'packing'
    when 'packing' then 'ready_for_dispatch'
    when 'ready_for_dispatch' then 'out_for_delivery'
    when 'parts_preparation' then 'assembly'
    when 'assembly' then 'quality_check'
    when 'quality_check' then 'ready_for_dispatch'
    else null
  end;
  if expected is null or expected<>p_stage then raise exception 'This is not the next valid fulfillment stage.'; end if;
  update public.orders set fulfillment_stage=p_stage where id=p_order;
  if p_note is not null and btrim(p_note)<>'' then
    update public.order_fulfillment_history set note=btrim(p_note)
    where id=(select id from public.order_fulfillment_history where order_id=p_order order by created_at desc,id desc limit 1);
  end if;
  update public.order_fulfillment_history set created_by=p_admin
  where id=(select id from public.order_fulfillment_history where order_id=p_order order by created_at desc,id desc limit 1);
end;
$$;
revoke all on function public.lnr_advance_order_fulfillment(uuid,text,uuid,text) from public,anon,authenticated;
grant execute on function public.lnr_advance_order_fulfillment(uuid,text,uuid,text) to service_role;

do $$
begin
  alter publication supabase_realtime add table public.order_fulfillment_history;
exception when duplicate_object then null;
when undefined_object then null;
end $$;

commit;
