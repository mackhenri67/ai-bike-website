begin;

alter table public.customer_locations
  add column if not exists landmark text;

create or replace function public.lnr_append_delivery_landmark()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $function$
declare
  saved_landmark text;
begin
  if new.fulfillment_method = 'delivery' and new.customer_id is not null then
    select nullif(btrim(location.landmark), '')
      into saved_landmark
    from public.customer_locations as location
    where location.customer_id = new.customer_id
    order by location.is_default desc, location.created_at desc
    limit 1;

    if saved_landmark is not null then
      new.shipping_address := concat_ws(
        E'\n',
        nullif(btrim(new.shipping_address), ''),
        'Landmark: ' || saved_landmark
      );
    end if;
  end if;

  return new;
end;
$function$;

drop trigger if exists orders_append_delivery_landmark on public.orders;

create trigger orders_append_delivery_landmark
before insert on public.orders
for each row
execute function public.lnr_append_delivery_landmark();

commit;
