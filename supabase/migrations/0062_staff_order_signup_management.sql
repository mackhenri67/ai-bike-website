-- Allow active staff to carry out order and event-signup operations.
-- Refund settlement remains restricted to administrators by its own functions
-- and API guards. Event creation/edit/delete also remains administrator-only.

begin;

create or replace function public.lnr_set_order_status(
  p_order uuid,
  p_status text,
  p_admin uuid,
  p_note text default null
)
returns void
language plpgsql
set search_path = public, pg_temp
as $function$
declare
  o public.orders%rowtype;
  r record;
begin
  if p_admin is null
     or (not public.lnr_is_admin(p_admin) and not public.lnr_is_staff(p_admin)) then
    raise exception 'Administrator or active staff access required.';
  end if;

  select * into o from public.orders where id = p_order for update;
  if not found then raise exception 'Order not found.'; end if;
  if p_status = o.status then return; end if;
  if o.status = 'cancelled' then
    raise exception 'A cancelled order cannot be reopened. Place a new order to reserve stock.';
  end if;
  if not (
    p_status = 'cancelled'
    or (o.status = 'pending' and p_status in ('shipping', 'completed'))
    or (o.status = 'shipping' and p_status = 'completed')
  ) then
    raise exception 'This status change is not allowed.';
  end if;
  if p_status in ('shipping', 'completed')
     and o.payment_method = 'gcash' and o.payment_status <> 'paid' then
    raise exception 'Verify the GCash payment before shipping/completing the order.';
  end if;

  if p_status = 'cancelled' then
    for r in
      select product_id, sum(quantity)::integer as n
      from public.order_items
      where order_id = p_order and product_id is not null
      group by product_id order by product_id
    loop
      update public.products set stock = stock + r.n where id = r.product_id;
    end loop;

    for r in
      select product_variant_id, sum(quantity)::integer as n
      from public.order_items
      where order_id = p_order and product_variant_id is not null
      group by product_variant_id order by product_variant_id
    loop
      update public.product_variants set stock = stock + r.n where id = r.product_variant_id;
    end loop;

    for r in
      select distinct product_id
      from public.order_items
      where order_id = p_order and product_id is not null
      order by product_id
    loop
      if exists (
        select 1 from public.product_variants
        where product_id = r.product_id and not retired
      ) then
        update public.products
        set stock = (
          select coalesce(sum(stock) filter (where available and not retired), 0)
          from public.product_variants where product_id = r.product_id
        )
        where id = r.product_id;
      end if;
    end loop;
  end if;

  update public.orders
  set status = p_status,
      stock_restored_at = case when p_status = 'cancelled' then now() else stock_restored_at end
  where id = p_order;

  insert into public.order_status_history(order_id, status, note, created_by)
  values (
    p_order,
    p_status,
    case
      when p_status = 'cancelled' then coalesce(nullif(trim(p_note), ''), 'Order cancelled; stock restored')
      else nullif(trim(p_note), '')
    end,
    p_admin
  );
end;
$function$;

create or replace function public.lnr_advance_order_fulfillment(
  p_order uuid,
  p_stage text,
  p_admin uuid,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  o public.orders%rowtype;
  expected text;
begin
  if p_admin is null
     or (not public.lnr_is_admin(p_admin) and not public.lnr_is_staff(p_admin)) then
    raise exception 'Administrator or active staff access required.';
  end if;
  if p_note is not null and length(p_note) > 1000 then
    raise exception 'Tracking note must be 1,000 characters or fewer.';
  end if;

  select * into o from public.orders where id = p_order for update;
  if o.id is null then raise exception 'Order not found.'; end if;
  if o.status <> 'shipping' then
    raise exception 'Only approved orders can be moved through fulfillment.';
  end if;
  if o.payment_method = 'gcash' and o.payment_status <> 'paid' then
    raise exception 'Verify GCash payment before preparing this order.';
  end if;

  if o.fulfillment_method = 'pickup' then
    expected := case o.fulfillment_stage
      when 'to_pack' then 'packing'
      when 'packing' then 'ready_for_pickup'
      when 'parts_preparation' then 'assembly'
      when 'assembly' then 'quality_check'
      when 'quality_check' then 'ready_for_pickup'
      when 'ready_for_pickup' then 'picked_up'
      else null
    end;
  else
    expected := case o.fulfillment_stage
      when 'to_pack' then 'packing'
      when 'packing' then 'ready_for_dispatch'
      when 'ready_for_dispatch' then 'out_for_delivery'
      when 'parts_preparation' then 'assembly'
      when 'assembly' then 'quality_check'
      when 'quality_check' then 'ready_for_dispatch'
      else null
    end;
  end if;

  if expected is null or expected <> p_stage then
    raise exception 'This is not the next valid fulfillment stage.';
  end if;

  if p_stage = 'picked_up' then
    update public.orders set fulfillment_stage = p_stage, status = 'completed'
    where id = p_order;
    insert into public.order_status_history(order_id, status, note, created_by)
    values (
      p_order, 'completed',
      coalesce(nullif(trim(p_note), ''), 'Order picked up by customer'),
      p_admin
    );
  else
    update public.orders set fulfillment_stage = p_stage where id = p_order;
  end if;

  if p_note is not null and btrim(p_note) <> '' then
    update public.order_fulfillment_history
    set note = btrim(p_note)
    where id = (
      select id from public.order_fulfillment_history
      where order_id = p_order order by created_at desc, id desc limit 1
    );
  end if;
  update public.order_fulfillment_history
  set created_by = p_admin
  where id = (
    select id from public.order_fulfillment_history
    where order_id = p_order order by created_at desc, id desc limit 1
  );
end;
$function$;

create or replace function public.lnr_review_order_payment(
  p_order uuid,
  p_decision text,
  p_admin uuid,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_order public.orders%rowtype;
  v_payment public.gcash_payments%rowtype;
  v_next_status text;
  v_refund_requested boolean;
  v_history_note text;
begin
  if p_admin is null
     or (not public.lnr_is_admin(p_admin) and not public.lnr_is_staff(p_admin)) then
    raise exception 'Administrator or active staff access required.';
  end if;
  if p_decision is null or p_decision not in ('paid', 'rejected') then
    raise exception 'Invalid payment decision.';
  end if;

  select * into v_order from public.orders where id = p_order for update;
  if not found or v_order.payment_method <> 'gcash' then
    raise exception 'This order is not awaiting payment review.';
  end if;
  v_refund_requested := exists (
    select 1 from public.order_gcash_refund_details
    where order_id = p_order and refund_receipt_path is null
  );
  if v_order.status <> 'pending'
     and not (v_order.status = 'cancelled' and v_refund_requested) then
    raise exception 'This order is not awaiting payment review.';
  end if;

  select * into v_payment from public.gcash_payments where order_id = p_order for update;
  if not found or v_payment.status <> 'pending' then
    raise exception 'This payment is not awaiting review.';
  end if;

  v_next_status := case
    when p_decision = 'paid' and v_order.status = 'pending' and not v_refund_requested then 'shipping'
    else v_order.status
  end;

  update public.gcash_payments
  set status = p_decision,
      rejection_reason = case when p_decision = 'rejected' then nullif(trim(p_reason), '') else null end,
      reviewed_by = p_admin,
      reviewed_at = now()
  where id = v_payment.id;

  update public.orders
  set payment_status = p_decision,
      status = v_next_status,
      payment_reference = v_payment.reference_number,
      updated_at = now()
  where id = p_order;

  v_history_note := case
    when p_decision = 'paid' and v_refund_requested then 'GCash payment verified; customer refund remains in Returns / Refunds awaiting transfer'
    when p_decision = 'rejected' and v_refund_requested then 'GCash payment rejected; no refund is due; order remains pending for customer follow-up'
    when p_decision = 'paid' then 'GCash payment verified'
    else 'GCash payment rejected: ' || coalesce(nullif(trim(p_reason), ''), 'submit a corrected proof')
  end;
  insert into public.order_status_history(order_id, status, note, created_by)
  values (p_order, v_next_status, v_history_note, p_admin);
end;
$function$;

create or replace function public.lnr_review_event_payment(
  p_registration uuid,
  p_decision text,
  p_admin uuid,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  r public.event_registrations%rowtype;
  v_refund_requested boolean;
  v_next_status text;
begin
  if p_admin is null
     or (not public.lnr_is_admin(p_admin) and not public.lnr_is_staff(p_admin)) then
    raise exception 'Administrator or active staff access required.';
  end if;
  if p_decision is null or p_decision not in ('paid', 'rejected') then
    raise exception 'Invalid payment decision.';
  end if;
  select * into r from public.event_registrations where id = p_registration for update;
  if not found then
    raise exception 'This registration is not awaiting payment review.';
  end if;
  v_refund_requested := exists (
    select 1 from public.event_gcash_refund_details
    where registration_id = p_registration and refund_receipt_path is null
  );
  if (r.status <> 'registered' and not (r.status = 'cancelled' and v_refund_requested))
     or r.payment_status <> 'pending' or r.proof_screenshot_url is null then
    raise exception 'This registration is not awaiting payment review.';
  end if;

  v_next_status := r.status;
  update public.event_registrations
  set payment_status = p_decision,
      status = v_next_status,
      rejection_reason = case when p_decision = 'rejected' then nullif(trim(p_reason), '') else null end,
      reviewed_at = now(),
      reviewed_by = p_admin,
      updated_at = now()
  where id = r.id;
end;
$function$;

create or replace function public.lnr_set_registration_status(
  p_registration uuid,
  p_status text,
  p_admin uuid
)
returns void
language plpgsql
set search_path = public, pg_temp
as $function$
declare
  eid uuid;
begin
  if p_admin is null
     or (not public.lnr_is_admin(p_admin) and not public.lnr_is_staff(p_admin)) then
    raise exception 'Administrator or active staff access required.';
  end if;
  if p_status is null or p_status not in ('registered', 'cancelled') then
    raise exception 'Invalid registration status.';
  end if;
  select event_id into eid from public.event_registrations where id = p_registration;
  if not found then raise exception 'Registration not found.'; end if;
  perform id from public.events where id = eid for update;
  perform id from public.event_registrations where id = p_registration for update;
  update public.event_registrations set status = p_status where id = p_registration;
end;
$function$;

commit;
