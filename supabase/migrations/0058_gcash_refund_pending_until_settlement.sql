-- Keep customer-requested GCash cancellations in Returns / Refunds until settlement.
-- Orders and event registrations become Cancelled only after a successful transfer is recorded.

begin;

create or replace function public.lnr_submit_customer_gcash_refund_details(
  p_order uuid, p_user uuid, p_gcash_name text, p_gcash_number text, p_gcash_qr_path text default null
)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_order public.orders%rowtype;
  v_affected integer;
  v_payment_verified boolean;
  v_payment_failed boolean;
  v_payment_submitted boolean;
begin
  if char_length(trim(coalesce(p_gcash_name, ''))) not between 2 and 120 then
    raise exception 'Enter the name registered to your GCash account.';
  end if;
  if char_length(regexp_replace(coalesce(p_gcash_number, ''), '[^0-9]', '', 'g')) not between 7 and 15 then
    raise exception 'Enter a valid GCash mobile number.';
  end if;

  select * into v_order from public.orders where id = p_order for update;
  if not found or not exists (
    select 1 from public.customers
     where id = v_order.customer_id and auth_user_id = p_user and status = 'active'
  ) or public.lnr_is_admin(p_user) then
    raise exception 'Order not available for your account.';
  end if;
  if v_order.status <> 'pending' then
    raise exception 'Orders can only be placed in Refunds / Returns while still processing.';
  end if;

  v_payment_verified :=
    lower(trim(coalesce(v_order.payment_status, ''))) in ('paid','refunded','approved','verified','success','successful')
    or exists (select 1 from public.gcash_payments where order_id = p_order and lower(trim(coalesce(status, ''))) in ('paid','approved','verified','success','successful'));
  v_payment_failed :=
    lower(trim(coalesce(v_order.payment_status, ''))) in ('failed','rejected','unpaid')
    or exists (select 1 from public.gcash_payments where order_id = p_order and lower(trim(coalesce(status, ''))) in ('failed','rejected','unpaid'));
  v_payment_submitted :=
    not v_payment_failed and (
      lower(trim(coalesce(v_order.payment_status, ''))) in ('pending','pending_verification','awaiting_verification','submitted','processing')
      or exists (select 1 from public.gcash_payments where order_id = p_order and lower(trim(coalesce(status, ''))) in ('pending','pending_verification','awaiting_verification','submitted','processing','paid','approved','verified','success','successful'))
    );

  if lower(trim(coalesce(v_order.payment_method, ''))) <> 'gcash' or coalesce(v_order.total, 0) <= 0 or not v_payment_submitted then
    raise exception 'A pending or verified GCash payment is required for this refund workflow.';
  end if;
  if v_payment_verified then
    update public.orders set payment_status = 'paid', updated_at = now()
     where id = p_order and lower(trim(coalesce(payment_status, ''))) not in ('paid','refunded');
  end if;

  insert into public.order_gcash_refund_details (order_id, customer_id, gcash_name, gcash_number, gcash_qr_path, updated_at)
  values (p_order, v_order.customer_id, trim(p_gcash_name), trim(p_gcash_number), p_gcash_qr_path, now())
  on conflict (order_id) do update set
    customer_id = excluded.customer_id, gcash_name = excluded.gcash_name,
    gcash_number = excluded.gcash_number, gcash_qr_path = excluded.gcash_qr_path, updated_at = now()
  where public.order_gcash_refund_details.refund_receipt_path is null;

  get diagnostics v_affected = row_count;
  if v_affected = 0 then raise exception 'This refund has already been settled. Contact LNR Cycle Center for assistance.'; end if;

  -- Do not cancel or release stock here. The admin verifies payment, sends the
  -- refund, then calls lnr_complete_order_gcash_refund with the transfer receipt.
end;
$$;

create or replace function public.lnr_restore_order_stock_for_gcash_refund(p_order uuid, p_admin uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  o public.orders%rowtype;
  r record;
begin
  if not public.lnr_is_admin(p_admin) then raise exception 'Administrator access required.'; end if;
  select * into o from public.orders where id = p_order for update;
  if not found then raise exception 'Order not found.'; end if;
  if o.stock_restored_at is not null then return; end if;

  for r in
    select product_id, sum(quantity)::integer as quantity from public.order_items
     where order_id = p_order and product_id is not null group by product_id order by product_id
  loop update public.products set stock = stock + r.quantity where id = r.product_id; end loop;

  for r in
    select product_variant_id, sum(quantity)::integer as quantity from public.order_items
     where order_id = p_order and product_variant_id is not null group by product_variant_id order by product_variant_id
  loop update public.product_variants set stock = stock + r.quantity where id = r.product_variant_id; end loop;

  for r in
    select distinct product_id from public.order_items
     where order_id = p_order and product_id is not null order by product_id
  loop
    if exists (select 1 from public.product_variants where product_id = r.product_id and not retired) then
      update public.products set stock = (
        select coalesce(sum(stock) filter (where available and not retired), 0)
          from public.product_variants where product_id = r.product_id
      ) where id = r.product_id;
    end if;
  end loop;

  update public.orders set stock_restored_at = now() where id = p_order;
end;
$$;

create or replace function public.lnr_review_order_payment(p_order uuid, p_decision text, p_admin uuid, p_reason text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_order public.orders%rowtype;
  v_payment public.gcash_payments%rowtype;
  v_next_status text;
  v_refund_requested boolean;
  v_history_note text;
begin
  if not public.lnr_is_admin(p_admin) then raise exception 'Administrator access required.'; end if;
  if p_decision is null or p_decision not in ('paid', 'rejected') then raise exception 'Invalid payment decision.'; end if;

  select * into v_order from public.orders where id = p_order for update;
  if not found or v_order.payment_method <> 'gcash' then raise exception 'This order is not awaiting payment review.'; end if;
  v_refund_requested := exists (
    select 1 from public.order_gcash_refund_details where order_id = p_order and refund_receipt_path is null
  );
  if v_order.status <> 'pending' and not (v_order.status = 'cancelled' and v_refund_requested) then
    raise exception 'This order is not awaiting payment review.';
  end if;

  select * into v_payment from public.gcash_payments where order_id = p_order for update;
  if not found or v_payment.status <> 'pending' then raise exception 'This payment is not awaiting review.'; end if;

  v_next_status := case
    when p_decision = 'paid' and v_order.status = 'pending' and not v_refund_requested then 'shipping'
    when p_decision = 'rejected' and v_order.status = 'pending' and v_refund_requested then 'cancelled'
    else v_order.status
  end;

  update public.gcash_payments set status = p_decision,
    rejection_reason = case when p_decision = 'rejected' then nullif(trim(p_reason), '') else null end,
    reviewed_by = p_admin, reviewed_at = now()
   where id = v_payment.id;

  if v_next_status = 'cancelled' and v_order.status <> 'cancelled' then
    perform public.lnr_restore_order_stock_for_gcash_refund(p_order, p_admin);
  end if;

  update public.orders set payment_status = p_decision, status = v_next_status,
    payment_reference = v_payment.reference_number, updated_at = now()
   where id = p_order;

  v_history_note := case
    when p_decision = 'paid' and v_refund_requested then 'GCash payment verified; customer refund remains in Returns / Refunds awaiting transfer'
    when p_decision = 'rejected' and v_refund_requested then 'GCash payment rejected; no refund is due and the order was cancelled'
    when p_decision = 'paid' then 'GCash payment verified'
    else 'GCash payment rejected: ' || coalesce(nullif(trim(p_reason), ''), 'submit a corrected proof')
  end;
  insert into public.order_status_history(order_id, status, note, created_by)
  values (p_order, v_next_status, v_history_note, p_admin);
end;
$$;

create or replace function public.lnr_complete_order_gcash_refund(p_order uuid, p_admin uuid, p_receipt_path text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  o public.orders%rowtype;
  d public.order_gcash_refund_details%rowtype;
  v_payment_paid boolean;
begin
  if not public.lnr_is_admin(p_admin) then raise exception 'Administrator access required.'; end if;
  if p_receipt_path is null or length(p_receipt_path) > 600
     or split_part(p_receipt_path, '/', 1) <> 'admin' or split_part(p_receipt_path, '/', 2) <> p_order::text
     or p_receipt_path like '%..%' or p_receipt_path like '%://%' then
    raise exception 'Invalid GCash refund receipt path.';
  end if;

  select * into o from public.orders where id = p_order for update;
  if not found or o.payment_method <> 'gcash' or coalesce(o.total, 0) <= 0 or o.status not in ('pending', 'cancelled') then
    raise exception 'This order is not awaiting a GCash refund.';
  end if;
  select * into d from public.order_gcash_refund_details where order_id = p_order for update;
  if not found or d.refund_receipt_path is not null then raise exception 'This GCash refund is already settled or has no customer details.'; end if;

  v_payment_paid := o.payment_status in ('paid', 'refunded') or exists (
    select 1 from public.gcash_payments where order_id = p_order and status = 'paid'
  );
  if not v_payment_paid then raise exception 'Approve the GCash payment before recording its refund.'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'order-gcash-refunds' and name = p_receipt_path) then
    raise exception 'Refund receipt upload not found.';
  end if;

  if o.stock_restored_at is null then perform public.lnr_restore_order_stock_for_gcash_refund(p_order, p_admin); end if;

  update public.order_gcash_refund_details set refund_receipt_path = p_receipt_path,
    receipt_uploaded_at = now(), receipt_uploaded_by = p_admin, updated_at = now()
   where order_id = p_order;
  update public.orders set payment_status = 'refunded', status = 'cancelled',
    stock_restored_at = coalesce(stock_restored_at, now()), updated_at = now()
   where id = p_order;
  insert into public.order_status_history(order_id, status, note, created_by)
  values (p_order, 'cancelled', 'GCash refund transfer completed; receipt recorded', p_admin);
end;
$$;

create or replace function public.lnr_review_event_payment(p_registration uuid, p_decision text, p_admin uuid, p_reason text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r public.event_registrations%rowtype;
  v_refund_requested boolean;
  v_next_status text;
begin
  if not public.lnr_is_admin(p_admin) then raise exception 'Administrator access required.'; end if;
  if p_decision is null or p_decision not in ('paid', 'rejected') then raise exception 'Invalid payment decision.'; end if;
  select * into r from public.event_registrations where id = p_registration for update;
  if not found or r.status <> 'registered' or r.payment_status <> 'pending' or r.proof_screenshot_url is null then
    raise exception 'This registration is not awaiting payment review.';
  end if;
  v_refund_requested := exists (
    select 1 from public.event_gcash_refund_details where registration_id = p_registration and refund_receipt_path is null
  );
  v_next_status := case when p_decision = 'rejected' and v_refund_requested then 'cancelled' else r.status end;
  update public.event_registrations set payment_status = p_decision, status = v_next_status,
    rejection_reason = case when p_decision = 'rejected' then nullif(trim(p_reason), '') else null end,
    reviewed_at = now(), reviewed_by = p_admin, updated_at = now()
   where id = r.id;
end;
$$;

create or replace function public.lnr_complete_event_gcash_refund(p_registration uuid, p_admin uuid, p_receipt_path text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r public.event_registrations%rowtype;
  d public.event_gcash_refund_details%rowtype;
begin
  if not public.lnr_is_admin(p_admin) then raise exception 'Administrator access required.'; end if;
  if p_receipt_path is null or length(p_receipt_path) > 600
     or split_part(p_receipt_path, '/', 1) <> 'admin' or split_part(p_receipt_path, '/', 2) <> 'events'
     or split_part(p_receipt_path, '/', 3) <> p_registration::text
     or p_receipt_path like '%..%' or p_receipt_path like '%://%' then
    raise exception 'Invalid event refund receipt path.';
  end if;

  select * into r from public.event_registrations where id = p_registration for update;
  if not found or r.payment_method <> 'gcash' or coalesce(r.amount_paid, 0) <= 0
     or r.attendance_status = 'completed' or r.status not in ('registered', 'cancelled') then
    raise exception 'This registration is not awaiting a GCash refund.';
  end if;
  select * into d from public.event_gcash_refund_details where registration_id = p_registration for update;
  if not found or d.refund_receipt_path is not null then raise exception 'This GCash refund is already settled or has no customer details.'; end if;
  if r.payment_status not in ('paid', 'refunded') then raise exception 'Approve the GCash payment before recording its refund.'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'order-gcash-refunds' and name = p_receipt_path) then
    raise exception 'Refund receipt upload not found.';
  end if;

  update public.event_gcash_refund_details set refund_receipt_path = p_receipt_path,
    receipt_uploaded_at = now(), receipt_uploaded_by = p_admin, updated_at = now()
   where registration_id = p_registration;
  update public.event_registrations set status = 'cancelled', payment_status = 'refunded', updated_at = now()
   where id = p_registration;
end;
$$;

revoke all on function public.lnr_submit_customer_gcash_refund_details(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.lnr_submit_customer_gcash_refund_details(uuid, uuid, text, text, text) to service_role;
revoke all on function public.lnr_restore_order_stock_for_gcash_refund(uuid, uuid) from public, anon, authenticated;
grant execute on function public.lnr_restore_order_stock_for_gcash_refund(uuid, uuid) to service_role;
revoke all on function public.lnr_review_order_payment(uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function public.lnr_review_order_payment(uuid, text, uuid, text) to service_role;
revoke all on function public.lnr_complete_order_gcash_refund(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.lnr_complete_order_gcash_refund(uuid, uuid, text) to service_role;
revoke all on function public.lnr_review_event_payment(uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function public.lnr_review_event_payment(uuid, text, uuid, text) to service_role;
revoke all on function public.lnr_complete_event_gcash_refund(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.lnr_complete_event_gcash_refund(uuid, uuid, text) to service_role;

commit;
