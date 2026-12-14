begin;

create index if not exists orders_payment_confirmed_at_paid_idx
  on public.orders (payment_confirmed_at)
  where payment_status = 'paid' and payment_confirmed_at is not null;

create index if not exists orders_payment_confirmed_by_idx
  on public.orders (payment_confirmed_by)
  where payment_confirmed_by is not null;

create index if not exists return_requests_refunded_at_idx
  on public.return_requests (refunded_at)
  where status = 'refunded' and refunded_at is not null;

create index if not exists event_registrations_reviewed_at_paid_idx
  on public.event_registrations (reviewed_at)
  where payment_status = 'paid' and status = 'registered' and reviewed_at is not null;

commit;
