begin;

alter table public.orders
  add column if not exists payment_confirmed_at timestamptz,
  add column if not exists payment_confirmed_by uuid references auth.users(id);

alter table public.return_requests
  add column if not exists refunded_amount numeric(12,2),
  add column if not exists refunded_at timestamptz;

update public.orders o
set payment_confirmed_at = gp.reviewed_at,
    payment_confirmed_by = gp.reviewed_by
from public.gcash_payments gp
where gp.order_id = o.id
  and gp.status = 'paid'
  and o.payment_status = 'paid'
  and o.payment_confirmed_at is null
  and gp.reviewed_at is not null;

update public.orders o
set payment_confirmed_at = o.created_at,
    payment_confirmed_by = o.recorded_by
where o.payment_status = 'paid'
  and o.sale_channel = 'in_store'
  and o.payment_confirmed_at is null;

update public.return_requests r
set refunded_amount = case
      when r.return_scope = 'build' then greatest(0, o.subtotal - o.discount)
      when o.subtotal > 0 then greatest(0, i.line_total * ((o.subtotal - o.discount) / o.subtotal))
      else greatest(0, i.line_total)
    end,
    refunded_at = coalesce(r.refunded_at, r.updated_at)
from public.orders o
join public.order_items i on i.order_id = o.id
where r.order_id = o.id
  and r.order_item_id = i.id
  and r.status = 'refunded'
  and (r.refunded_amount is null or r.refunded_at is null);

create or replace function public.lnr_capture_payment_confirmation()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $function$
begin
  if new.payment_status = 'paid' then
    if tg_op = 'INSERT' then
      new.payment_confirmed_at := coalesce(new.payment_confirmed_at, clock_timestamp());
      new.payment_confirmed_by := coalesce(new.payment_confirmed_by, auth.uid(), new.recorded_by);
    elsif old.payment_status is distinct from 'paid' then
      new.payment_confirmed_at := coalesce(new.payment_confirmed_at, clock_timestamp());
      new.payment_confirmed_by := coalesce(new.payment_confirmed_by, auth.uid(), new.recorded_by);
    end if;
  end if;
  return new;
end;
$function$;

drop trigger if exists lnr_capture_payment_confirmation on public.orders;
create trigger lnr_capture_payment_confirmation
before insert or update of payment_status on public.orders
for each row execute function public.lnr_capture_payment_confirmation();

create or replace function public.lnr_confirm_order_payment(
  p_order uuid,
  p_user uuid
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  o public.orders%rowtype;
begin
  if p_user is null
     or (not public.lnr_is_admin(p_user) and not public.lnr_is_staff(p_user)) then
    raise exception 'Administrator or active staff access required.';
  end if;

  select * into o from public.orders where id = p_order for update;
  if not found then raise exception 'Order not found.'; end if;
  if o.status not in ('shipping', 'completed') then
    raise exception 'Confirm payment only after the order has been handed over to the customer.';
  end if;
  if o.payment_method not in ('cash', 'cod') then
    raise exception 'Only Cash and Cash on Delivery orders can use manual payment confirmation.';
  end if;
  if o.payment_status = 'paid' then
    raise exception 'This order payment has already been confirmed.';
  end if;
  if o.payment_status not in ('pending', 'rejected') then
    raise exception 'This order is not awaiting payment confirmation.';
  end if;

  update public.orders
  set payment_status = 'paid',
      payment_confirmed_at = clock_timestamp(),
      payment_confirmed_by = p_user,
      updated_at = clock_timestamp()
  where id = p_order;

  insert into public.order_status_history(order_id, status, note, created_by)
  values (p_order, o.status, 'Cash payment collected and confirmed by admin/staff.', p_user);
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
      payment_confirmed_at = case when p_decision = 'paid' then coalesce(payment_confirmed_at, now()) else payment_confirmed_at end,
      payment_confirmed_by = case when p_decision = 'paid' then coalesce(payment_confirmed_by, p_admin) else payment_confirmed_by end,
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

drop function if exists public.lnr_review_return(uuid, uuid, text, text);
create function public.lnr_review_return(
  p_user uuid,
  p_request uuid,
  p_status text,
  p_note text default null,
  p_refunded_amount numeric default null
)
returns jsonb
language plpgsql
set search_path = public, pg_temp
as $function$
declare
  r public.return_requests%rowtype;
  o public.orders%rowtype;
  i public.order_items%rowtype;
  note text := nullif(btrim(p_note), '');
  max_refund numeric(12,2);
  already_refunded numeric(12,2);
begin
  if p_user is null or not public.lnr_is_admin(p_user) then
    raise exception 'Administrator access required.';
  end if;

  select * into r from public.return_requests where id = p_request for update;
  if r.id is null then raise exception 'Return request not found.'; end if;
  if p_status is null or not (
    (r.status = 'pending' and p_status in ('approved','rejected'))
    or (r.status = 'return_selected' and p_status = 'received')
    or (r.status = 'received' and p_status = 'refunded')
  ) then
    raise exception 'This return status cannot be changed that way.';
  end if;
  if coalesce(char_length(note),0) > 2000 then raise exception 'Notes must not exceed 2000 characters.'; end if;
  if p_status in ('rejected','refunded') and coalesce(char_length(note),0) < 10 then
    raise exception 'Enter a rejection reason or actual refund reference (at least 10 characters).';
  end if;

  if p_status = 'refunded' then
    if p_refunded_amount is null or p_refunded_amount <= 0 then
      raise exception 'Enter the actual amount refunded.';
    end if;

    select * into o from public.orders where id = r.order_id;
    select * into i from public.order_items where id = r.order_item_id;
    if o.id is null or i.id is null then raise exception 'The original order item could not be found.'; end if;

    max_refund := case
      when r.return_scope = 'build' then greatest(0, o.subtotal - o.discount)
      when o.subtotal > 0 then greatest(0, i.line_total * ((o.subtotal - o.discount) / o.subtotal))
      else greatest(0, i.line_total)
    end;
    select coalesce(sum(refunded_amount),0) into already_refunded
    from public.return_requests
    where order_id = r.order_id and status = 'refunded' and id <> r.id;

    if p_refunded_amount > max_refund + 0.01
       or already_refunded + p_refunded_amount > greatest(0, o.subtotal - o.discount) + 0.01 then
      raise exception 'The refund amount exceeds the remaining refundable order value.';
    end if;
  end if;

  update public.return_requests
  set status = p_status,
      updated_at = clock_timestamp(),
      reviewed_by = case when p_status in ('approved','rejected') then p_user else reviewed_by end,
      reviewed_at = case when p_status in ('approved','rejected') then clock_timestamp() else reviewed_at end,
      review_note = case when p_status in ('approved','rejected') then note else review_note end,
      refund_reference = case when p_status = 'refunded' then note else refund_reference end,
      refunded_amount = case when p_status = 'refunded' then round(p_refunded_amount,2) else refunded_amount end,
      refunded_at = case when p_status = 'refunded' then clock_timestamp() else refunded_at end
  where id = r.id
  returning * into r;

  insert into public.return_request_events(request_id,actor_id,actor_role,status,note)
  values(r.id,p_user,'admin',p_status,note);
  return to_jsonb(r);
end;
$function$;

revoke all on function public.lnr_confirm_order_payment(uuid, uuid) from public, anon, authenticated;
grant execute on function public.lnr_confirm_order_payment(uuid, uuid) to service_role;
revoke all on function public.lnr_review_order_payment(uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function public.lnr_review_order_payment(uuid, text, uuid, text) to service_role;
revoke all on function public.lnr_review_return(uuid, uuid, text, text, numeric) from public, anon, authenticated;
grant execute on function public.lnr_review_return(uuid, uuid, text, text, numeric) to service_role;

commit;
