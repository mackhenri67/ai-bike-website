-- Integrated cycling-event communication for LNR Cycle Center.
-- Apply after 0038_event_early_bird_pricing.sql.
-- Adds admin announcements, registration/payment status notifications,
-- event-detail update notices, and dedupe keys for scheduled reminders.

begin;

create table if not exists public.event_announcements (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  title text not null check (char_length(btrim(title)) between 3 and 120),
  message text not null check (char_length(btrim(message)) between 5 and 2000),
  recipient_count integer not null default 0 check (recipient_count >= 0),
  created_at timestamptz not null default now()
);
create index if not exists event_announcements_event_created_idx
  on public.event_announcements(event_id, created_at desc);
alter table public.event_announcements enable row level security;
revoke all on public.event_announcements from public, anon, authenticated;
grant all on public.event_announcements to service_role;

alter table public.customer_notifications
  add column if not exists event_id uuid references public.events(id) on delete cascade,
  add column if not exists announcement_id uuid references public.event_announcements(id) on delete cascade,
  add column if not exists dedupe_key text;
create unique index if not exists customer_notifications_dedupe_key_uidx
  on public.customer_notifications(dedupe_key) where dedupe_key is not null;
create index if not exists customer_notifications_event_idx
  on public.customer_notifications(event_id, created_at desc) where event_id is not null;

-- Atomically save the announcement and notify every active registrant.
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
  where r.event_id = v_event.id and r.status = 'registered'
  on conflict (dedupe_key) where dedupe_key is not null do nothing;

  get diagnostics v_count = row_count;
  update public.event_announcements set recipient_count = v_count where id = v_announcement.id;
  return jsonb_build_object('announcement_id', v_announcement.id, 'recipient_count', v_count);
end;
$$;

revoke all on function public.lnr_publish_event_announcement(uuid, uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.lnr_publish_event_announcement(uuid, uuid, text, text)
  to service_role;

-- Notify registration received, payment submitted, approved, or rejected.
create or replace function public.notify_customer_registration_update()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_title text;
  v_message text;
  v_type text;
  v_key text;
  v_href text;
begin
  v_href := '/profile?tab=events&ticket=' || new.registration_code;

  if tg_op = 'INSERT' then
    if new.status = 'registered' and new.payment_status = 'paid' then
      v_title := 'Your event ticket is ready';
      v_message := 'Your registration is confirmed and your event ticket is ready to view.';
      v_type := 'ticket_ready';
      v_key := 'event-registration:' || new.id::text || ':ticket-ready';
    elsif new.status = 'registered' then
      v_title := 'Event registration received';
      v_message := 'Your registration has been received. Complete the payment step shown on your event registration to confirm your place.';
      v_type := 'registration_received';
      v_key := 'event-registration:' || new.id::text || ':received';
    end if;
  elsif new.status is distinct from old.status then
    if new.status = 'cancelled' then
      v_title := 'Your event registration was cancelled';
      v_message := 'Your registration for this event has been cancelled.';
      v_type := 'ticket_cancelled';
      v_key := 'event-registration:' || new.id::text || ':cancelled:' || clock_timestamp()::text;
    end if;
  elsif new.payment_status is distinct from old.payment_status then
    if new.payment_status = 'paid' then
      v_title := 'Your event ticket is ready';
      v_message := 'Your event payment has been approved and your registration is confirmed. Your ticket is available in My Events.';
      v_type := 'ticket_ready';
      v_key := 'event-registration:' || new.id::text || ':paid:' || clock_timestamp()::text;
    elsif new.payment_status = 'rejected' then
      v_title := 'Your event payment needs attention';
      v_message := coalesce(nullif(btrim(new.rejection_reason), ''),
        'Your submitted event payment could not be verified. Open your ticket to review the next steps.');
      v_type := 'ticket_payment_rejected';
      v_key := 'event-registration:' || new.id::text || ':rejected:' || clock_timestamp()::text;
    end if;
  elsif new.proof_screenshot_url is distinct from old.proof_screenshot_url
    and new.proof_screenshot_url is not null
    and new.payment_status = 'pending' then
    v_title := 'Event payment submitted';
    v_message := 'Your payment proof has been submitted and is awaiting verification by LNR Cycle Center.';
    v_type := 'ticket_payment_submitted';
    v_key := 'event-registration:' || new.id::text || ':proof:' || md5(new.proof_screenshot_url);
  end if;

  if v_title is not null and new.customer_id is not null then
    insert into public.customer_notifications (
      customer_id, section, notification_type, title, message, href,
      registration_id, event_id, dedupe_key
    ) values (
      new.customer_id, 'events', v_type, v_title, v_message, v_href,
      new.id, new.event_id, v_key
    )
    on conflict (dedupe_key) where dedupe_key is not null do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists event_registrations_notify_customer_insert on public.event_registrations;
create trigger event_registrations_notify_customer_insert
  after insert on public.event_registrations
  for each row execute function public.notify_customer_registration_update();

drop trigger if exists event_registrations_notify_customer_update on public.event_registrations;
create trigger event_registrations_notify_customer_update
  after update of status, payment_status, proof_screenshot_url on public.event_registrations
  for each row execute function public.notify_customer_registration_update();

-- Notify registrants when published event details such as date/location change.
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
    where r.event_id = new.id and r.status = 'registered'
    on conflict (dedupe_key) where dedupe_key is not null do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists events_notify_customers_details_updated on public.events;
create trigger events_notify_customers_details_updated
  after update of title, description, event_date, location on public.events
  for each row execute function public.notify_customers_event_details_updated();

commit;
