-- GCash refund destination details for customer-cancelled paid orders and event registrations.
-- Refunds are not marked complete until an administrator uploads the transfer receipt.

begin;

create table if not exists public.order_gcash_refund_details (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  gcash_name text not null check (char_length(trim(gcash_name)) between 2 and 120),
  gcash_number text not null check (char_length(regexp_replace(gcash_number, '[^0-9]', '', 'g')) between 7 and 15),
  gcash_qr_path text,
  refund_receipt_path text,
  submitted_at timestamptz not null default now(),
  receipt_uploaded_at timestamptz,
  receipt_uploaded_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.event_gcash_refund_details (
  id uuid primary key default gen_random_uuid(),
  registration_id uuid not null unique references public.event_registrations(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  gcash_name text not null check (char_length(trim(gcash_name)) between 2 and 120),
  gcash_number text not null check (char_length(regexp_replace(gcash_number, '[^0-9]', '', 'g')) between 7 and 15),
  gcash_qr_path text,
  refund_receipt_path text,
  submitted_at timestamptz not null default now(),
  receipt_uploaded_at timestamptz,
  receipt_uploaded_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create index if not exists order_gcash_refund_details_customer_idx
  on public.order_gcash_refund_details(customer_id);
create index if not exists event_gcash_refund_details_customer_idx
  on public.event_gcash_refund_details(customer_id);

alter table public.order_gcash_refund_details enable row level security;
alter table public.event_gcash_refund_details enable row level security;
revoke all on public.order_gcash_refund_details from anon, authenticated;
revoke all on public.event_gcash_refund_details from anon, authenticated;
grant all on public.order_gcash_refund_details to service_role;
grant all on public.event_gcash_refund_details to service_role;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('order-gcash-refunds','order-gcash-refunds',false,10485760,array['image/jpeg','image/png','image/webp'])
on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;

commit;
