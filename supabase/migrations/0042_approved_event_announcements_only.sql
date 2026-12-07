-- Restrict event announcements and their notifications to approved tickets.
-- In this system, approved means status = registered AND payment_status = paid.

begin;

-- Remove previously delivered announcement notifications from tickets that
-- are no longer active and payment-approved.
delete from public.customer_notifications n
using public.event_registrations r
where n.registration_id = r.id
  and n.notification_type in ('event_announcement', 'event_details_updated')
  and not (r.status = 'registered' and r.payment_status = 'paid');

-- Announcements are only sent to active registrations with paid/approved tickets.
create or replace function public.lnr_publish_event_announcement(
  p_event uuid, p_admin uuid, p_title text, p_message text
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
  if p_admin is null or not public.lnr_is_admin(p_admin) then
    raise exception 'Administrator access required.';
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
  where r.event_id = v_event.id
    and r.status = 'registered'
    and r.payment_status = 'paid'
  on conflict (dedupe_key) do nothing;

  get diagnostics v_count = row_count;
  update public.event_announcements set recipient_count = v_count where id = v_announcement.id;
  return jsonb_build_object('announcement_id', v_announcement.id, 'recipient_count', v_count);
end;
$$;

-- Event-detail update notices follow the same approved-ticket rule.
create or replace function public.notify_customers_event_details_updated()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_message text;
  v_key text;
begin
  if new.status = 'published' and (
    new.title is distinct from old.title
    or new.description is distinct from old.description
    or new.event_date is distinct from old.event_date
    or new.location is distinct from old.location
  ) then
    v_message := 'Management updated the details for ' || new.title
      || '. Review the latest event schedule, venue, and instructions in My Events.';
    v_key := 'event-details:' || new.id::text || ':' ||
      md5(concat_ws('|', coalesce(new.title, ''), coalesce(new.description, ''),
        coalesce(new.event_date::text, ''), coalesce(new.location, '')));

    insert into public.customer_notifications (
      customer_id, section, notification_type, title, message, href,
      registration_id, event_id, dedupe_key
    )
    select r.customer_id, 'events', 'event_details_updated', 'Event details updated',
      v_message, '/profile?tab=events&ticket=' || r.registration_code,
      r.id, new.id, v_key || ':' || r.id::text
    from public.event_registrations r
    where r.event_id = new.id
      and r.status = 'registered'
      and r.payment_status = 'paid'
    on conflict (dedupe_key) do nothing;
  end if;
  return new;
end;
$$;

-- If a once-approved ticket is cancelled, refunded, or otherwise becomes
-- unapproved, remove its announcement notifications immediately.
create or replace function public.purge_unapproved_event_announcement_notifications()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status <> 'registered' or new.payment_status <> 'paid' then
    delete from public.customer_notifications
    where registration_id = new.id
      and notification_type in ('event_announcement', 'event_details_updated');
  end if;
  return new;
end;
$$;

drop trigger if exists event_registrations_purge_unapproved_announcement_notifications
  on public.event_registrations;
create trigger event_registrations_purge_unapproved_announcement_notifications
  after update of status, payment_status on public.event_registrations
  for each row
  when (
    new.status is distinct from old.status
    or new.payment_status is distinct from old.payment_status
  )
  execute function public.purge_unapproved_event_announcement_notifications();

commit;
