-- Delivery confirmation notes and photos for customer order details.
begin;
create table if not exists public.order_delivery_proofs (
  order_id uuid primary key references public.orders(id) on delete cascade,
  note text,
  photo_paths text[] not null default '{}',
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint order_delivery_proof_note_length check (note is null or length(note) <= 1000),
  constraint order_delivery_proof_photo_count check (cardinality(photo_paths) <= 5)
);
alter table public.order_delivery_proofs enable row level security;
drop policy if exists order_delivery_proofs_customer_read on public.order_delivery_proofs;
create policy order_delivery_proofs_customer_read
  on public.order_delivery_proofs for select to authenticated
  using (exists (
    select 1 from public.orders o
    join public.customers c on c.id = o.customer_id
    where o.id = order_delivery_proofs.order_id
      and c.auth_user_id = auth.uid()
  ));
grant select on public.order_delivery_proofs to authenticated;
grant all on public.order_delivery_proofs to service_role;
commit;
