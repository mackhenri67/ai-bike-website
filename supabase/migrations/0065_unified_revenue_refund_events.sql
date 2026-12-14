-- A single, auditable set of actual refund settlements for all revenue views.
-- Preserve GCash order payments after the refund so revenue is reduced on the
-- settlement date rather than removing the original payment from history.
begin;

update public.orders o
set payment_confirmed_at = gp.reviewed_at,
    payment_confirmed_by = gp.reviewed_by
from public.gcash_payments gp
where gp.order_id = o.id
  and gp.status = 'paid'
  and o.payment_status = 'refunded'
  and o.payment_confirmed_at is null
  and gp.reviewed_at is not null;

create or replace view public.lnr_revenue_refund_events
with (security_invoker = true)
as
select
  r.id as id,
  r.refunded_at as refunded_at,
  case when o.custom_build_id is null then coalesce(r.refunded_amount, 0) else 0 end::numeric as product_refunded_amount,
  case when o.custom_build_id is not null then coalesce(r.refunded_amount, 0) else 0 end::numeric as custom_build_refunded_amount,
  0::numeric as labor_refunded_amount,
  0::numeric as ticket_refunded_amount,
  case when r.return_scope = 'build' then 'Custom Bike Build' else coalesce(i.product_name, 'Returned item') end::text as item_name,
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
  g.receipt_uploaded_at,
  case when o.custom_build_id is null then greatest(0, o.subtotal - o.discount) else 0 end::numeric,
  case when o.custom_build_id is not null then greatest(0, o.subtotal - o.discount) else 0 end::numeric,
  greatest(0, coalesce(o.labor_cost, 0))::numeric,
  0::numeric,
  'Order cancellation refund'::text,
  'GCash order cancellation'::text
from public.order_gcash_refund_details g
join public.orders o on o.id = g.order_id
where g.refund_receipt_path is not null
  and g.receipt_uploaded_at is not null
  and o.payment_status = 'refunded'

union all

select
  g.id,
  g.receipt_uploaded_at,
  0::numeric,
  0::numeric,
  0::numeric,
  greatest(0, coalesce(r.amount_paid, 0))::numeric,
  coalesce(e.title, 'Event ticket refund')::text,
  'GCash event cancellation'::text
from public.event_gcash_refund_details g
join public.event_registrations r on r.id = g.registration_id
left join public.events e on e.id = r.event_id
where g.refund_receipt_path is not null
  and g.receipt_uploaded_at is not null
  and r.payment_status = 'refunded';

revoke all on public.lnr_revenue_refund_events from public, anon, authenticated;
grant select on public.lnr_revenue_refund_events to service_role;

commit;
