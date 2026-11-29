-- Store a private screenshot of the completed refund for each return request.
begin;
alter table public.return_requests
 add column if not exists refund_receipt_path text;
commit;
