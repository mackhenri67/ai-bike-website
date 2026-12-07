-- Optional photos for individual customer product reviews.
-- Apply after 0041_customer_product_reviews.sql.
begin;

alter table public.customer_product_reviews
  add column if not exists image_path text;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values (
  'customer-product-reviews',
  'customer-product-reviews',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']::text[]
)
on conflict(id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists customer_product_reviews_private_guard on storage.objects;
create policy customer_product_reviews_private_guard
on storage.objects as restrictive
for all to anon, authenticated
using (bucket_id <> 'customer-product-reviews')
with check (bucket_id <> 'customer-product-reviews');

commit;
