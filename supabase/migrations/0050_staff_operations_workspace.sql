-- LNR Cycle Center — staff operations workspace
-- Adds order assignment, internal notes, staff presence, and staff notifications.
-- Existing Orders / Events / Messages permissions remain unchanged.

begin;

create table if not exists public.admin_order_assignments (
  order_id uuid primary key references public.orders(id) on delete cascade,
  assigned_staff_id uuid not null references auth.users(id) on delete restrict,
  assigned_by uuid references auth.users(id) on delete set null,
  assigned_at timestamptz not null default now()
);
create index if not exists admin_order_assignments_staff_idx
  on public.admin_order_assignments(assigned_staff_id, assigned_at desc);

create table if not exists public.admin_order_internal_notes (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  author_id uuid references auth.users(id) on delete set null,
  author_name text not null,
  author_email text,
  author_role text not null check (author_role in ('admin','staff')),
  note text not null check (char_length(btrim(note)) between 1 and 1500),
  created_at timestamptz not null default now()
);
create index if not exists admin_order_internal_notes_order_idx
  on public.admin_order_internal_notes(order_id, created_at desc);

create table if not exists public.admin_staff_presence (
  staff_id uuid primary key references auth.users(id) on delete cascade,
  status text not null default 'available'
    check (status in ('available','busy','away')),
  updated_at timestamptz not null default now()
);

create table if not exists public.admin_staff_notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references auth.users(id) on delete cascade,
  notification_type text not null,
  title text not null,
  message text not null,
  href text not null default '/admin/dashboard',
  entity_type text,
  entity_id text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists admin_staff_notifications_recipient_created_idx
  on public.admin_staff_notifications(recipient_id, created_at desc);
create index if not exists admin_staff_notifications_unread_idx
  on public.admin_staff_notifications(recipient_id, created_at desc)
  where read_at is null;

alter table public.admin_order_assignments enable row level security;
alter table public.admin_order_internal_notes enable row level security;
alter table public.admin_staff_presence enable row level security;
alter table public.admin_staff_notifications enable row level security;

revoke all on public.admin_order_assignments, public.admin_order_internal_notes,
  public.admin_staff_presence, public.admin_staff_notifications
  from public, anon, authenticated;
grant select, insert, update, delete on public.admin_order_assignments,
  public.admin_order_internal_notes, public.admin_staff_presence,
  public.admin_staff_notifications to service_role;

-- Shared notification helper. A NULL recipient means every active staff account.
create or replace function public.lnr_notify_active_staff(
  p_type text,
  p_title text,
  p_message text,
  p_href text,
  p_entity_type text default null,
  p_entity_id text default null,
  p_recipient uuid default null
)
returns void
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
begin
  insert into public.admin_staff_notifications(
    recipient_id, notification_type, title, message, href, entity_type, entity_id
  )
  select u.id, left(p_type, 80), left(p_title, 140), left(p_message, 500),
         left(coalesce(p_href, '/admin/dashboard'), 240), p_entity_type, p_entity_id
  from auth.users u
  where u.raw_app_meta_data ->> 'role' = 'staff'
    and coalesce(u.raw_app_meta_data ->> 'staff_disabled', 'false') <> 'true'
    and (p_recipient is null or u.id = p_recipient);
end;
$$;
revoke all on function public.lnr_notify_active_staff(text,text,text,text,text,text,uuid)
  from public, anon, authenticated;
grant execute on function public.lnr_notify_active_staff(text,text,text,text,text,text,uuid)
  to service_role;

-- New orders notify all active staff.
create or replace function public.lnr_notify_staff_new_order()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.lnr_notify_active_staff(
    'new_order', 'New order received',
    'Order ' || coalesce(new.order_number::text, left(new.id::text, 8)) || ' is awaiting review.',
    '/admin/orders?tab=pending', 'order', new.id::text
  );
  return new;
end;
$$;
drop trigger if exists orders_notify_staff_new_order on public.orders;
create trigger orders_notify_staff_new_order
  after insert on public.orders
  for each row execute function public.lnr_notify_staff_new_order();

-- GCash payment submissions notify staff who can review payments in Orders.
create or replace function public.lnr_notify_staff_pending_gcash()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status = 'pending' then
    perform public.lnr_notify_active_staff(
      'payment_review', 'Payment needs verification',
      'A GCash payment submission is waiting for review.',
      '/admin/orders?tab=pending', 'order', new.order_id::text
    );
  end if;
  return new;
end;
$$;
drop trigger if exists gcash_payments_notify_staff_pending on public.gcash_payments;
create trigger gcash_payments_notify_staff_pending
  after insert on public.gcash_payments
  for each row execute function public.lnr_notify_staff_pending_gcash();

-- Customer-originated chat messages notify the shared Messages team.
create or replace function public.lnr_notify_staff_customer_message()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.sender_role = 'customer' then
    perform public.lnr_notify_active_staff(
      'customer_message', 'New customer message',
      'A customer sent a new message to LNR Cycle Center.',
      '/admin/messages', 'conversation', new.conversation_id::text
    );
  end if;
  return new;
end;
$$;
drop trigger if exists chat_messages_notify_staff_customer on public.chat_messages;
create trigger chat_messages_notify_staff_customer
  after insert on public.chat_messages
  for each row execute function public.lnr_notify_staff_customer_message();

-- New event registrations notify staff who can review signups and tickets.
create or replace function public.lnr_notify_staff_event_registration()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.lnr_notify_active_staff(
    'event_registration', 'New event registration',
    'A rider has registered for an LNR event.',
    '/admin/events?tab=signups', 'registration', new.id::text
  );
  return new;
end;
$$;
drop trigger if exists event_registrations_notify_staff on public.event_registrations;
create trigger event_registrations_notify_staff
  after insert on public.event_registrations
  for each row execute function public.lnr_notify_staff_event_registration();

-- Return/refund requests and meaningful status changes notify the same team.
create or replace function public.lnr_notify_staff_return_update()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    if new.status = 'pending' then
      perform public.lnr_notify_active_staff(
        'return_request', 'New return/refund request',
        'A customer submitted a return/refund request that needs review.',
        '/admin/orders?tab=returns', 'return', new.id::text
      );
    end if;
  elsif new.status is distinct from old.status then
    perform public.lnr_notify_active_staff(
      'return_update', 'Return/refund status updated',
      'A return/refund request has moved to ' || replace(new.status, '_', ' ') || '.',
      '/admin/orders?tab=returns', 'return', new.id::text
    );
  end if;
  return new;
end;
$$;
drop trigger if exists return_requests_notify_staff_insert on public.return_requests;
create trigger return_requests_notify_staff_insert
  after insert on public.return_requests
  for each row execute function public.lnr_notify_staff_return_update();
drop trigger if exists return_requests_notify_staff_status on public.return_requests;
create trigger return_requests_notify_staff_status
  after update of status on public.return_requests
  for each row execute function public.lnr_notify_staff_return_update();

-- Assignment changes notify the staff member who has just been assigned.
create or replace function public.lnr_notify_staff_order_assignment()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  order_label text;
begin
  if tg_op = 'INSERT' or new.assigned_staff_id is distinct from old.assigned_staff_id then
    select coalesce(order_number::text, left(id::text, 8))
      into order_label from public.orders where id = new.order_id;
    perform public.lnr_notify_active_staff(
      'order_assigned', 'Order assigned to you',
      'Order ' || coalesce(order_label, left(new.order_id::text, 8)) || ' has been assigned to you.',
      '/admin/work-queue', 'order', new.order_id::text, new.assigned_staff_id
    );
  end if;
  return new;
end;
$$;
drop trigger if exists admin_order_assignments_notify_staff on public.admin_order_assignments;
create trigger admin_order_assignments_notify_staff
  after insert or update on public.admin_order_assignments
  for each row execute function public.lnr_notify_staff_order_assignment();

comment on table public.admin_order_assignments is 'Current staff owner for each order in the shared work queue.';
comment on table public.admin_order_internal_notes is 'Private admin/staff handoff notes; never exposed to customers.';
comment on table public.admin_staff_presence is 'Staff availability state visible to administrators.';
comment on table public.admin_staff_notifications is 'Unread/read staff operational notifications.';

commit;
