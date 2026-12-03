-- Reversible soft-archive flag for admin order-list housekeeping.
-- Archived orders remain in the orders table and continue to count in all historical reports.
begin;
alter table public.orders
  add column if not exists archived_at timestamptz null;
comment on column public.orders.archived_at is
  'Admin soft-archive timestamp. Does not delete the order or exclude it from sales reporting.';
commit;
