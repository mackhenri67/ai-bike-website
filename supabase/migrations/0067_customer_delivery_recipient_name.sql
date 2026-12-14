begin;

alter table public.customers
  add column if not exists delivery_recipient_name text;

-- Existing customers start with their current account name as the initial
-- delivery recipient. Future edits remain separate from full_name.
update public.customers
set delivery_recipient_name = nullif(btrim(full_name), '')
where delivery_recipient_name is null;

commit;
