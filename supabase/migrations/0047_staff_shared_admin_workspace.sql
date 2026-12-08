begin;

-- Active store staff can use the admin Messages workspace, but suspended
-- staff accounts must not retain access. Staff identities remain distinct
-- from customer accounts.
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

-- Check staff identity without exposing auth.users to the invoker of the
-- customer chat RPC. This includes disabled staff identities so they can
-- never be mistaken for ordinary customer accounts.
create or replace function public.lnr_is_staff_identity(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public, auth, pg_temp
as $
  select exists (
    select 1
    from auth.users u
    where u.id = p_user
      and u.raw_app_meta_data ->> 'role' = 'staff'
  );
$;

revoke all on function public.lnr_is_staff_identity(uuid) from public, anon, authenticated;
grant execute on function public.lnr_is_staff_identity(uuid) to service_role;

-- Reuse the existing admin chat RPCs for staff. Their caller identity is
-- still verified against auth.users; customers continue to be checked
-- against their own active customer-directory row.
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

-- Staff can save the Away message settings shown on the shared Messages page.
create or replace function public.lnr_set_chat_away_message_settings(
  p_admin uuid,
  p_enabled boolean,
  p_message text,
  p_start_time time without time zone,
  p_end_time time without time zone
)
returns jsonb
language plpgsql
set search_path = public, pg_temp
as $$
declare
  message_value text := btrim(coalesce(p_message, ''));
begin
  if p_admin is null
    or (not public.lnr_is_admin(p_admin) and not public.lnr_is_staff(p_admin))
  then
    raise exception 'Administrator or active staff access required.';
  end if;
  if p_enabled is null or p_start_time is null or p_end_time is null then
    raise exception 'Complete the away message schedule.';
  end if;
  if char_length(message_value) > 1000 then
    raise exception 'The away message must be 1000 characters or fewer.';
  end if;
  if p_enabled and message_value = '' then
    raise exception 'Enter the message customers should receive.';
  end if;
  if p_enabled and p_start_time = p_end_time then
    raise exception 'The start and end times must be different.';
  end if;

  update public.shop_settings
  set away_message_enabled = p_enabled,
      away_message = message_value,
      away_start_time = p_start_time,
      away_end_time = p_end_time,
      updated_at = clock_timestamp(),
      updated_by = p_admin
  where id = true;

  if not found then
    raise exception 'Shop settings are unavailable.';
  end if;

  return jsonb_build_object(
    'enabled', p_enabled,
    'message', message_value,
    'start_time', p_start_time,
    'end_time', p_end_time
  );
end;
$$;

-- Staff can publish event announcements as part of the Events workspace.
-- The function still requires a published event and validates all content.
create or replace function public.lnr_publish_event_announcement(
  p_event uuid,
  p_admin uuid,
  p_title text,
  p_message text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_event public.events%rowtype;
  v_announcement public.event_announcements%rowtype;
  v_count integer := 0;
begin
  if p_admin is null
    or (not public.lnr_is_admin(p_admin) and not public.lnr_is_staff(p_admin))
  then
    raise exception 'Administrator or active staff access required.';
  end if;

  if p_title is null or char_length(btrim(p_title)) not between 3 and 120 then
    raise exception 'Announcement titles must be between 3 and 120 characters.';
  end if;
  if p_message is null or char_length(btrim(p_message)) not between 5 and 2000 then
    raise exception 'Announcement messages must be between 5 and 2,000 characters.';
  end if;

  select * into v_event from public.events where id = p_event for update;
  if not found or v_event.status <> 'published' then
    raise exception 'Only published events can send announcements.';
  end if;

  insert into public.event_announcements(event_id, created_by, title, message)
  values (p_event, p_admin, btrim(p_title), btrim(p_message))
  returning * into v_announcement;

  insert into public.customer_notifications (
    customer_id, section, notification_type, title, message, href,
    registration_id, event_id, announcement_id, dedupe_key
  )
  select
    r.customer_id, 'events', 'event_announcement', v_announcement.title,
    'New announcement for ' || v_event.title || ': ' || v_announcement.message,
    '/profile?tab=events&ticket=' || r.registration_code,
    r.id, v_event.id, v_announcement.id,
    'event-announcement:' || v_announcement.id::text || ':' || r.id::text
  from public.event_registrations r
  where r.event_id = v_event.id and r.status = 'registered'
  on conflict (dedupe_key) do nothing;

  get diagnostics v_count = row_count;
  update public.event_announcements set recipient_count = v_count where id = v_announcement.id;
  return jsonb_build_object('announcement_id', v_announcement.id, 'recipient_count', v_count);
end;
$$;

-- Conversation deletion is intentionally stronger than normal Messages
-- access: only a full administrator can permanently delete a conversation.
create or replace function public.lnr_chat_delete_conversation(p_user uuid, p_conversation uuid)
returns jsonb
language plpgsql
set search_path = public, pg_temp
as $$
declare
  c public.chat_conversations%rowtype;
begin
  if p_user is null or not public.lnr_is_admin(p_user) then
    raise exception 'Administrator access required.';
  end if;

  select * into c from public.chat_conversations where id = p_conversation for update;
  if c.id is not null then
    insert into public.chat_image_cleanup(object_path, conversation_id)
    select object_path, conversation_id
    from public.chat_attachments
    where conversation_id = c.id
    on conflict(object_path) do nothing;

    delete from public.chat_messages where conversation_id = c.id;
    delete from public.chat_attachments where conversation_id = c.id;
    delete from public.chat_conversations where id = c.id;
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.lnr_chat_delete_conversation(uuid, uuid) from public, anon, authenticated;
grant execute on function public.lnr_chat_delete_conversation(uuid, uuid) to service_role;

revoke all on function public.lnr_set_chat_away_message_settings(uuid, boolean, text, time without time zone, time without time zone)
  from public, anon, authenticated;
grant execute on function public.lnr_set_chat_away_message_settings(uuid, boolean, text, time without time zone, time without time zone)
  to service_role;

revoke all on function public.lnr_publish_event_announcement(uuid, uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.lnr_publish_event_announcement(uuid, uuid, text, text)
  to service_role;

commit;
