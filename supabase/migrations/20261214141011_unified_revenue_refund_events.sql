begin;

create or replace view public.lnr_revenue_refund_events
with (security_invoker = true)
as
select
  r.id,
  r.refunded_at,
  case
    when o.custom_build_id is null then coalesce(r.refunded_amount, 0)
    else 0
  end as product_refunded_amount,
  case
    when o.custom_build_id is not null then coalesce(r.refunded_amount, 0)
    else 0
  end as custom_build_refunded_amount,
  0::numeric as labor_refunded_amount,
  0::numeric as ticket_refunded_amount,
  case
    when r.return_scope = 'build' then 'Custom Bike Build'
    else coalesce(i.product_name, 'Returned item')
  end as item_name,
  'Product return'::text as source
from public.return_requests r
join public.orders o on o.id = r.order_id
join public.order_items i on i.id = r.order_item_id
where r.status = 'refunded'
  and r.refunded_at is not null
  and coalesce(r.refunded_amount, 0) > 0

union all

select
  g.id,
  g.receipt_uploaded_at as refunded_at,
  case
    when o.custom_build_id is null then greatest(0, o.subtotal - o.discount)
    else 0
  end as product_refunded_amount,
  case
    when o.custom_build_id is not null then greatest(0, o.subtotal - o.discount)
    else 0
  end as custom_build_refunded_amount,
  greatest(0, coalesce(o.labor_cost, 0)) as labor_refunded_amount,
  0::numeric as ticket_refunded_amount,
  'Order cancellation refund'::text as item_name,
  'GCash order cancellation'::text as source
from public.order_gcash_refund_details g
join public.orders o on o.id = g.order_id
where g.refund_receipt_path is not null
  and g.receipt_uploaded_at is not null
  and o.payment_status = 'refunded'

union all

select
  g.id,
  g.receipt_uploaded_at as refunded_at,
  0::numeric as product_refunded_amount,
  0::numeric as custom_build_refunded_amount,
  0::numeric as labor_refunded_amount,
  greatest(0, coalesce(r.amount_paid, 0)) as ticket_refunded_amount,
  coalesce(e.title, 'Event ticket refund') as item_name,
  'GCash event cancellation'::text as source
from public.event_gcash_refund_details g
join public.event_registrations r on r.id = g.registration_id
left join public.events e on e.id = r.event_id
where g.refund_receipt_path is not null
  and g.receipt_uploaded_at is not null
  and r.payment_status = 'refunded';

commit;
