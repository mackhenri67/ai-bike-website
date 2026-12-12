-- Allow an admin to verify a GCash proof after a customer has cancelled
-- an order, without reopening the cancelled order or undoing its stock return.
-- Such a payment is refundable only when the customer has submitted refund
-- destination details and no settlement receipt has been uploaded.

begin;

create or replace function public.lnr_review_order_payment(
  p_order uuid,
  p_decision text,
  p_admin uuid,
  p_reason text default null
)
returns void
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_payment public.gcash_payments%rowtype;
  v_next_status text;
  v_is_cancelled_refund boolean;
  v_history_note text;
begin
  if not public.lnr_is_admin(p_admin) then
    raise exception 'Administrator access required.';
  end if;

  if p_decision is null or p_decision not in ('paid', 'rejected') then
    raise exception 'Invalid payment decision.';
  end if;

  select *
    into v_order
    from public.orders
   where id = p_order
   for update;

  if not found or v_order.payment_method <> 'gcash' then
    raise exception 'This order is not awaiting payment review.';
  end if;

  v_is_cancelled_refund :=
    v_order.status = 'cancelled'
    and exists (
      select 1
        from public.order_gcash_refund_details refund_details
       where refund_details.order_id = p_order
         and refund_details.refund_receipt_path is null
    );

  if v_order.status <> 'pending' and not v_is_cancelled_refund then
    raise exception 'This order is not awaiting payment review.';
  end if;

  select *
    into v_payment
    from public.gcash_payments
   where order_id = p_order
   for update;

  if not found or v_payment.status <> 'pending' then
    raise exception 'This payment is not awaiting review.';
  end if;

  -- Normal orders move to shipping once approved. Cancelled refund orders
  -- remain cancelled; their approved payment makes the refund queue eligible.
  v_next_status := case
    when p_decision = 'paid' and v_order.status = 'pending' then 'shipping'
    else v_order.status
  end;

  update public.gcash_payments
     set status = p_decision,
         rejection_reason = case
           when p_decision = 'rejected' then nullif(trim(p_reason), '')
           else null
         end,
         reviewed_by = p_admin,
         reviewed_at = now()
   where id = v_payment.id;

  update public.orders
     set payment_status = p_decision,
         status = v_next_status,
         payment_reference = v_payment.reference_number
   where id = p_order;

  v_history_note := case
    when p_decision = 'paid' and v_is_cancelled_refund
      then 'GCash payment verified after customer cancellation; refund settlement is now eligible'
    when p_decision = 'paid'
      then 'GCash payment verified'
    else 'GCash payment rejected: ' || coalesce(nullif(trim(p_reason), ''), 'submit a corrected proof')
  end;

  insert into public.order_status_history(order_id, status, note, created_by)
  values (p_order, v_next_status, v_history_note, p_admin);
end;
$$;

commit;
