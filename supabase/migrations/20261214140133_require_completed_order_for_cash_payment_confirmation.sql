begin;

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
  if o.status <> 'completed' then
    raise exception 'Confirm payment only after the customer has received or picked up the order.';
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

commit;
