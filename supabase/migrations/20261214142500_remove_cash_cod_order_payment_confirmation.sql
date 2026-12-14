-- Cash/COD receipts are no longer confirmed through a separate order action.
begin;
drop function if exists public.lnr_confirm_order_payment(uuid, uuid);
commit;
