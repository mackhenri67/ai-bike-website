-- Finalize GCash customer cancellations only after refund destination details are submitted.
-- An order that still says pending verification is treated as potentially paid;
-- explicit failed/rejected GCash proofs remain eligible for ordinary cancellation.

begin;

create or replace function public.lnr_submit_customer_gcash_refund_details(
  p_order uuid,
  p_user uuid,
  p_gcash_name text,
  p_gcash_number text,
  p_gcash_qr_path text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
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

  select *
    into v_order
    from public.orders
   where id = p_order
   for update;

  if not found
     or not exists (
       select 1
         from public.customers
        where id = v_order.customer_id
          and auth_user_id = p_user
          and status = 'active'
     )
     or public.lnr_is_admin(p_user) then
    raise exception 'Order not available for your account.';
  end if;

  if v_order.status <> 'pending' then
    raise exception 'Orders can only be cancelled while still processing.';
  end if;

  v_payment_verified :=
    lower(trim(coalesce(v_order.payment_status, ''))) in ('paid','refunded','approved','verified','success','successful')
    or exists (
      select 1
        from public.gcash_payments
       where order_id = p_order
         and lower(trim(coalesce(status, ''))) in ('paid','approved','verified','success','successful')
    );

  v_payment_failed :=
    lower(trim(coalesce(v_order.payment_status, ''))) in ('failed','rejected','unpaid')
    or exists (
      select 1
        from public.gcash_payments
       where order_id = p_order
         and lower(trim(coalesce(status, ''))) in ('failed','rejected','unpaid')
    );

  v_payment_submitted :=
    not v_payment_failed
    and (
      lower(trim(coalesce(v_order.payment_status, ''))) in ('pending','pending_verification','awaiting_verification','submitted','processing')
      or exists (
        select 1
          from public.gcash_payments
         where order_id = p_order
           and lower(trim(coalesce(status, ''))) in ('pending','pending_verification','awaiting_verification','submitted','processing','paid','approved','verified','success','successful')
      )
    );

  if lower(trim(coalesce(v_order.payment_method, ''))) <> 'gcash'
     or coalesce(v_order.total, 0) <= 0
     or not v_payment_submitted then
    raise exception 'A pending or verified GCash payment is required for this refund workflow.';
  end if;

  -- Preserve pending verification status. Only verified payment rows can promote
  -- the legacy orders.payment_status field to paid.
  if v_payment_verified then
    update public.orders
       set payment_status = 'paid',
           updated_at = now()
     where id = p_order
       and lower(trim(coalesce(payment_status, ''))) not in ('paid','refunded');
  end if;

  insert into public.order_gcash_refund_details (
    order_id,
    customer_id,
    gcash_name,
    gcash_number,
    gcash_qr_path,
    updated_at
  )
  values (
    p_order,
    v_order.customer_id,
    trim(p_gcash_name),
    trim(p_gcash_number),
    p_gcash_qr_path,
    now()
  )
  on conflict (order_id) do update
    set customer_id = excluded.customer_id,
        gcash_name = excluded.gcash_name,
        gcash_number = excluded.gcash_number,
        gcash_qr_path = excluded.gcash_qr_path,
        updated_at = now()
  where public.order_gcash_refund_details.refund_receipt_path is null;

  get diagnostics v_affected = row_count;
  if v_affected = 0 then
    raise exception 'This refund has already been settled. Contact LNR Cycle Center for assistance.';
  end if;

  -- Existing cancellation RPC restores product and variant stock and writes history.
  -- Any failure rolls back the refund details inserted above as part of this transaction.
  perform public.lnr_cancel_customer_order(p_order, p_user);
end;
$$;

revoke all on function public.lnr_submit_customer_gcash_refund_details(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.lnr_submit_customer_gcash_refund_details(uuid, uuid, text, text, text) to service_role;

commit;
