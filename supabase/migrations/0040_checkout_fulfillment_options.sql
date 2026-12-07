-- Checkout fulfillment selection: delivery or store pickup.
-- Store pickup has no shipping charge/address and uses GCash only.
begin;

alter table public.orders
  add column if not exists fulfillment_method text not null default 'delivery';

alter table public.orders drop constraint if exists orders_fulfillment_method_check;
alter table public.orders add constraint orders_fulfillment_method_check
  check (fulfillment_method in ('delivery', 'pickup'));

alter table public.orders drop constraint if exists orders_fulfillment_stage_check;
alter table public.orders add constraint orders_fulfillment_stage_check
  check (fulfillment_stage in (
    'order_placed','to_pack','packing','ready_for_dispatch','out_for_delivery',
    'parts_preparation','assembly','quality_check','ready_for_pickup','picked_up',
    'delivered','cancelled'
  ));

create or replace function public.lnr_place_order(
  p_user uuid,
  p_items jsonb,
  p_method text,
  p_fulfillment text
)
returns jsonb
language plpgsql
set search_path=public,pg_temp
as $$
declare
  c public.customers%rowtype;
  loc public.customer_locations%rowtype;
  p public.products%rowtype;
  v public.product_variants%rowtype;
  item jsonb;
  qty integer;
  pid uuid;
  vid uuid;
  size_value text;
  color_value text;
  price_value numeric;
  total_value numeric := 0;
  shipping_value numeric;
  oid uuid;
  number_value text;
  sequence_value bigint;
  year_value integer := extract(year from now());
  builder boolean;
  has_custom_build boolean := false;
begin
  if p_fulfillment not in ('delivery', 'pickup') or p_fulfillment is null then
    raise exception 'Choose a valid fulfillment method.';
  end if;
  if p_method not in ('gcash', 'cod') or p_method is null then
    raise exception 'Choose a valid payment method.';
  end if;
  if p_fulfillment = 'pickup' and p_method <> 'gcash' then
    raise exception 'Store pickup currently requires GCash payment.';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array'
     or jsonb_array_length(p_items) not between 1 and 100
     or octet_length(p_items::text) > 200000 then
    raise exception 'Your cart is invalid or too large.';
  end if;

  select shipping_fee into shipping_value from public.shop_settings where id=true for share;
  if shipping_value is null then raise exception 'Shipping settings are unavailable.';end if;
  if p_fulfillment = 'pickup' then shipping_value := 0; end if;

  select * into c
  from public.customers
  where auth_user_id = p_user and status = 'active';
  if not found or public.lnr_is_admin(p_user) then
    raise exception 'Sign in with an active customer account.';
  end if;

  if p_fulfillment = 'delivery' then
    select * into loc
    from public.customer_locations
    where customer_id = c.id
    order by is_default desc, created_at desc
    limit 1;
    if not found or nullif(trim(loc.address), '') is null then
      raise exception 'Save a delivery location before checkout.';
    end if;
  end if;

  insert into public.order_number_counters(year, last_number)
  values (
    year_value,
    coalesce((
      select max(substring(order_number from '^ORD-[0-9]{4}-([0-9]+)$')::bigint)
      from public.orders
      where order_number like 'ORD-' || year_value || '-%'
    ), 0) + 1
  )
  on conflict(year) do update
    set last_number = order_number_counters.last_number + 1
  returning last_number into sequence_value;

  number_value := 'ORD-' || year_value || '-' || lpad(sequence_value::text, 6, '0');

  insert into public.orders(
    order_number, customer_id, customer_name, customer_email, customer_phone,
    shipping_address, shipping_latitude, shipping_longitude, subtotal,
    shipping_fee, discount, total, payment_method, payment_status, status,
    fulfillment_method
  )
  values (
    number_value, c.id, c.full_name, c.email, c.phone,
    case when p_fulfillment = 'delivery' then loc.address else null end,
    case when p_fulfillment = 'delivery' then loc.latitude else null end,
    case when p_fulfillment = 'delivery' then loc.longitude else null end,
    0, shipping_value, 0, shipping_value, p_method, 'pending', 'pending',
    p_fulfillment
  )
  returning id into oid;

  for item in
    select value
    from jsonb_array_elements(p_items)
    order by value->>'productId', value->>'size', value->>'color'
  loop
    if jsonb_typeof(item) is distinct from 'object'
       or jsonb_typeof(item->'quantity') is distinct from 'number'
       or coalesce(item->>'quantity', '') !~ '^[0-9]{1,5}$' then
      raise exception 'A cart quantity is invalid.';
    end if;

    qty := (item->>'quantity')::integer;
    if qty not between 1 and 10000 then
      raise exception 'A cart quantity is invalid.';
    end if;

    if coalesce(item->>'productId', '') !~
      '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'A product reference is invalid. Refresh your cart.';
    end if;

    pid := (item->>'productId')::uuid;
    select * into p from public.products where id = pid for update;
    if not found or p.status <> 'active' then
      raise exception 'A product is no longer available. Refresh your cart.';
    end if;
    if p.category_id is not null and not exists (
      select 1 from public.categories where id = p.category_id and is_active
    ) then
      raise exception 'A product category is unavailable.';
    end if;

    size_value := nullif(trim(item->>'size'), '');
    color_value := nullif(trim(item->>'color'), '');
    if length(coalesce(size_value, '')) > 4000
       or length(coalesce(color_value, '')) > 150 then
      raise exception 'Product options are invalid.';
    end if;

    builder := coalesce((item->>'builder_validated')::boolean, false);
    if builder then
      has_custom_build := true;
    end if;

    vid := null;
    price_value := p.price;

    if exists (
      select 1 from public.product_variants
      where product_id = pid and not retired
    ) then
      if nullif(item->>'variantId', '') is not null then
        select * into v
        from public.product_variants
        where id = (item->>'variantId')::uuid
          and product_id = pid and available and not retired
        for update;
      else
        if lower(coalesce(size_value, '')) in ('one size', 'standard') then size_value := null; end if;
        if lower(coalesce(color_value, '')) in ('default', 'standard') then color_value := null; end if;
        select * into v
        from public.product_variants
        where product_id = pid and available and not retired
          and (size is not null or color is not null)
          and nullif(trim(size), '') is not distinct from size_value
          and nullif(trim(color), '') is not distinct from color_value
        order by id
        limit 1
        for update;
      end if;

      if not found then
        raise exception 'The selected customization combination is unavailable.';
      end if;
      if v.stock < qty then
        raise exception 'Not enough stock for the selected combination.';
      end if;

      vid := v.id;
      price_value := v.price;
      select string_agg(key || ': ' || value, ' · ' order by key)
      into size_value from jsonb_each_text(v.options);
      color_value := null;
      update public.product_variants set stock = stock - qty where id = vid;
    elsif not builder and (
      lower(coalesce(size_value, '')) not in ('', 'one size', 'standard')
      or lower(coalesce(color_value, '')) not in ('', 'default', 'standard')
    ) then
      raise exception 'This product does not offer the selected size/color.';
    end if;

    if p.stock < qty then
      raise exception 'Not enough stock. Reduce the total quantity of this product.';
    end if;
    update public.products set stock = stock - qty where id = pid;

    insert into public.order_items(
      order_id, product_id, product_variant_id, product_name,
      size, color, unit_price, quantity, line_total
    )
    values (
      oid, pid, vid, p.name, size_value, color_value,
      price_value, qty, price_value * qty
    );

    total_value := total_value + price_value * qty;
  end loop;

  update public.orders
  set subtotal = total_value,
      total = total_value + shipping_value,
      custom_build_id = case when has_custom_build then gen_random_uuid() else null end
  where id = oid;

  insert into public.order_status_history(order_id, status, note)
  values (oid, 'pending', 'Order placed');

  return jsonb_build_object(
    'orderNumber', number_value,
    'total', total_value + shipping_value,
    'paymentMethod', p_method,
    'fulfillmentMethod', p_fulfillment
  );
end;
$$;

create or replace function public.lnr_place_order_with_fulfillment(
  p_user uuid,
  p_items jsonb,
  p_method text,
  p_expected_shipping numeric,
  p_fulfillment text
)
returns jsonb
language plpgsql
set search_path=public,pg_temp
as $$
declare
  actual_shipping numeric;
  expected_shipping numeric;
begin
  if p_fulfillment not in ('delivery', 'pickup') or p_fulfillment is null then
    raise exception 'Choose a valid fulfillment method.';
  end if;
  if p_fulfillment = 'pickup' and p_method <> 'gcash' then
    raise exception 'Store pickup currently requires GCash payment.';
  end if;
  select shipping_fee into actual_shipping
  from public.shop_settings where id=true for share;
  if actual_shipping is null then
    raise exception 'Shipping settings are unavailable.';
  end if;
  expected_shipping := case when p_fulfillment = 'delivery' then actual_shipping else 0 end;
  if p_expected_shipping is null or p_expected_shipping <> expected_shipping then
    raise exception 'The shipping fee changed. Refresh checkout to review the updated total before placing your order.';
  end if;
  return public.lnr_place_order(p_user, p_items, p_method, p_fulfillment);
end;
$$;

create or replace function public.lnr_sync_order_fulfillment_stage()
returns trigger
language plpgsql
set search_path=public,pg_temp
as $$
begin
  if new.status is distinct from old.status then
    if new.status='shipping' and old.status='pending' and new.fulfillment_stage='order_placed' then
      new.fulfillment_stage := case when new.custom_build_id is not null then 'parts_preparation' else 'to_pack' end;
    elsif new.status='completed' then
      new.fulfillment_stage := case when new.fulfillment_method='pickup' then 'picked_up' else 'delivered' end;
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
returns trigger
language plpgsql
security definer
set search_path=public,pg_temp
as $$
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
      when 'ready_for_pickup' then 'Your order is ready for pickup'
      when 'picked_up' then 'Your order has been picked up'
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

create or replace function public.lnr_advance_order_fulfillment(
  p_order uuid,
  p_stage text,
  p_admin uuid,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  o public.orders%rowtype;
  expected text;
begin
  if p_admin is null or not public.lnr_is_admin(p_admin) then
    raise exception 'Administrator access required.';
  end if;
  if p_note is not null and length(p_note)>1000 then
    raise exception 'Tracking note must be 1,000 characters or fewer.';
  end if;
  select * into o from public.orders where id=p_order for update;
  if o.id is null then raise exception 'Order not found.'; end if;
  if o.status<>'shipping' then raise exception 'Only approved orders can be moved through fulfillment.'; end if;
  if o.payment_method='gcash' and o.payment_status<>'paid' then
    raise exception 'Verify GCash payment before preparing this order.';
  end if;

  if o.fulfillment_method='pickup' then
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

  if expected is null or expected<>p_stage then
    raise exception 'This is not the next valid fulfillment stage.';
  end if;

  if p_stage='picked_up' then
    update public.orders
    set fulfillment_stage=p_stage, status='completed'
    where id=p_order;
    insert into public.order_status_history(order_id,status,note,created_by)
    values(p_order,'completed',coalesce(nullif(trim(p_note),''),'Order picked up by customer'),p_admin);
  else
    update public.orders set fulfillment_stage=p_stage where id=p_order;
  end if;

  if p_note is not null and btrim(p_note)<>'' then
    update public.order_fulfillment_history
    set note=btrim(p_note)
    where id=(select id from public.order_fulfillment_history
      where order_id=p_order order by created_at desc,id desc limit 1);
  end if;
  update public.order_fulfillment_history
  set created_by=p_admin
  where id=(select id from public.order_fulfillment_history
    where order_id=p_order order by created_at desc,id desc limit 1);
end;
$$;

revoke all on function public.lnr_place_order(uuid,jsonb,text,text) from public,anon,authenticated;
revoke all on function public.lnr_place_order_with_fulfillment(uuid,jsonb,text,numeric,text) from public,anon,authenticated;
grant execute on function public.lnr_place_order(uuid,jsonb,text,text) to service_role;
grant execute on function public.lnr_place_order_with_fulfillment(uuid,jsonb,text,numeric,text) to service_role;
revoke all on function public.lnr_advance_order_fulfillment(uuid,text,uuid,text) from public,anon,authenticated;
grant execute on function public.lnr_advance_order_fulfillment(uuid,text,uuid,text) to service_role;

commit;
