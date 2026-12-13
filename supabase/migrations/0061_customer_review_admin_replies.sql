-- Keep customer-visible shop replies separate from internal review notes.
begin;

alter table public.customer_build_reviews
  add column if not exists admin_reply text;

alter table public.customer_product_reviews
  add column if not exists admin_reply text;

comment on column public.customer_build_reviews.admin_reply is
  'Customer-visible response from LNR Cycle Center to this custom-build review.';
comment on column public.customer_product_reviews.admin_reply is
  'Customer-visible response from LNR Cycle Center to this product review.';

commit;
