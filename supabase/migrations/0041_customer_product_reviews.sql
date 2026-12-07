-- Individual verified-purchase product reviews.
-- Kept separate from customer_build_reviews so the homepage remains custom-build only.

begin;

create table if not exists public.customer_product_reviews (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  review_text text not null check (length(btrim(review_text)) between 5 and 600),
  public_display_name text not null,
  status text not null default 'approved'
    check (status in ('approved', 'rejected')),
  admin_note text,
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint customer_product_reviews_customer_product_unique
    unique (customer_id, product_id)
);

create index if not exists customer_product_reviews_product_status_created_idx
  on public.customer_product_reviews(product_id, status, created_at desc);
create index if not exists customer_product_reviews_customer_created_idx
  on public.customer_product_reviews(customer_id, created_at desc);

alter table public.customer_product_reviews enable row level security;
revoke all on public.customer_product_reviews from public, anon, authenticated;
grant all on public.customer_product_reviews to service_role;

commit;
