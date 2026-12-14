-- Keep the customer profile name separate from the recipient chosen for a delivery order.
-- This wrapper delegates all price, stock, shipping, and fulfillment checks to the existing checkout RPC,
-- then updates the order's customer_name snapshot in the same transaction so labels/details use the recipient.
begin;

create or replace function public.lnr_place_order_with_recipient(
  p_user uuid,
  p_items jsonb,
  p_method text,
  p_expected_shipping numeric,
  p_fulfillment text,
  p_recipient_name text
)
returns jsonb
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_result jsonb;
  v_customer_id uuid;
  v_recipient text := nullif(trim(p_recipient_name), '');
begin
  if p_fulfillment = 'delivery' then
    if v_recipient is null
       or length(v_recipient) < 2
       or length(v_recipient) > 150
       or v_recipient !~ '[[:alpha:]]' then
      raise exception 'Enter a valid recipient name (2–150 characters).';
    end if;
  end if;

  select id into v_customer_id
  from public.customers
  where auth_user_id = p_user
    and status = 'active';

  if v_customer_id is null then
    raise exception 'Sign in with an active customer account.';
  end if;

  -- Existing RPC performs fulfillment, shipping-fee, inventory, variant,
  -- pricing, and customer authorization checks.
  v_result := public.lnr_place_order_with_fulfillment(
    p_user,
    p_items,
    p_method,
    p_expected_shipping,
    p_fulfillment
  );

  if p_fulfillment = 'delivery' then
    update public.orders
    set customer_name = v_recipient
    where order_number = v_result ->> 'orderNumber'
      and customer_id = v_customer_id;

    if not found then
      raise exception 'The recipient name could not be saved to this order.';
    end if;
  end if;

  return v_result;
end;
$$;

revoke all on function public.lnr_place_order_with_recipient(uuid, jsonb, text, numeric, text, text)
  from public, anon, authenticated;
grant execute on function public.lnr_place_order_with_recipient(uuid, jsonb, text, numeric, text, text)
  to service_role;

commit;
