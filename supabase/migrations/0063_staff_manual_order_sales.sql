-- Let active staff record in-store sales from the shared Orders workspace.
-- The existing validation, stock checks, idempotency rules, and audit records
-- are preserved; only the caller-role check is widened.

begin;

do $migration$
declare
  function_definition text;
  old_guard text := 'if p_admin is null or not public.lnr_is_admin(p_admin) then';
  new_guard text := 'if p_admin is null or (not public.lnr_is_admin(p_admin) and not public.lnr_is_staff(p_admin)) then';
begin
  select pg_get_functiondef('public.lnr_record_store_sale(uuid,uuid,jsonb)'::regprocedure)
    into function_definition;

  if position(new_guard in function_definition) > 0 then
    return;
  end if;

  if position(old_guard in function_definition) = 0 then
    raise exception 'Expected store-sale administrator guard was not found; no function was changed.';
  end if;

  function_definition := replace(function_definition, old_guard, new_guard);
  execute function_definition;
end;
$migration$;

commit;
