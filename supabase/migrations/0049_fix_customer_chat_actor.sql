begin;

-- The customer chat RPC runs as service_role but lnr_chat_actor itself is
-- invoker-security. Never read auth.users directly from that function:
-- use this tightly scoped SECURITY DEFINER predicate instead.
create or replace function public.lnr_is_staff_identity(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public, auth, pg_temp
as $$
  select exists (
    select 1
    from auth.users u
    where u.id = p_user
      and u.raw_app_meta_data ->> 'role' = 'staff'
  );
$$;

revoke all on function public.lnr_is_staff_identity(uuid) from public, anon, authenticated;
grant execute on function public.lnr_is_staff_identity(uuid) to service_role;

-- Keep the active-staff check used by the admin workspace.
create or replace function public.lnr_is_staff(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public, auth, pg_temp
as $$
  select exists (
    select 1
    from auth.users u
    where u.id = p_user
      and u.raw_app_meta_data ->> 'role' = 'staff'
      and coalesce(u.raw_app_meta_data ->> 'staff_disabled', 'false') <> 'true'
  );
$$;

revoke all on function public.lnr_is_staff(uuid) from public, anon, authenticated;
grant execute on function public.lnr_is_staff(uuid) to service_role;

create or replace function public.lnr_chat_actor(p_user uuid, p_admin boolean)
returns uuid
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  cid uuid;
begin
  if p_user is null or p_admin is null then
    raise exception 'Sign in to use messages.';
  end if;

  if p_admin then
    if not public.lnr_is_admin(p_user) and not public.lnr_is_staff(p_user) then
      raise exception 'Administrator or staff access required.';
    end if;
    return null;
  end if;

  select id into cid
  from public.customers
  where auth_user_id = p_user and status = 'active';

  if cid is null
    or public.lnr_is_admin(p_user)
    or public.lnr_is_staff_identity(p_user)
  then
    raise exception 'An active customer account is required.';
  end if;

  return cid;
end;
$$;

revoke all on function public.lnr_chat_actor(uuid, boolean) from public, anon, authenticated;
grant execute on function public.lnr_chat_actor(uuid, boolean) to service_role;

commit;
