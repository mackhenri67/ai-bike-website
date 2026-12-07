-- Customer notifications for order and event ticket updates.
-- Apply after migration 0031.

begin;

create table if not exists public.customer_notifications (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  section text not null check (section in ('orders', 'events')),
  notification_type text not null,
  title text not null,
  message text not null,
  href text not null check (left(href, 1) = '/'),
  order_id uuid references public.orders(id) on delete cascade,
  registration_id uuid references public.event_registrations(id) on delete cascade,
  created_at timestamptz not null default now(),
  read_at timestamptz
);

create index if not exists customer_notifications_customer_created_idx
  on public.customer_notifications(customer_id, created_at desc);

create index if not exists customer_notifications_unread_idx
  on public.customer_notifications(customer_id, section, created_at desc)
  where read_at is null;

alter table public.customer_notifications enable row level security;

drop policy if exists "customer_notifications_select_own" on public.customer_notifications;
create policy "customer_notifications_select_own"
  on public.customer_notifications for select
  to authenticated
  using (
    customer_id in (
      select c.id from public.customers c where c.auth_user_id = auth.uid()
    )
  );

drop policy if exists "customer_notifications_update_own" on public.customer_notifications;
create policy "customer_notifications_update_own"
  on public.customer_notifications for update
  to authenticated
  using (
    customer_id in (
      select c.id from public.customers c where c.auth_user_id = auth.uid()
    )
  )
  with check (
    customer_id in (
      select c.id from public.customers c where c.auth_user_id = auth.uid()
    )
  );

grant select on public.customer_notifications to authenticated;
grant update (read_at) on public.customer_notifications to authenticated;
grant all on public.customer_notifications to service_role;

create or replace function public.notify_customer_order_update()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  notification_title text;
  notification_message text;
  notification_type text;
begin
  if new.customer_id is null then
    return new;
  end if;

  if new.status is distinct from old.status then
    if new.status = 'shipping' then
      notification_title := 'Your order is shipping';
      notification_message := case
        when new.payment_status = 'paid'
          and new.payment_status is distinct from old.payment_status
          then 'Your payment has been approved and your order is now on its way.'
        else 'Your order has been approved and is now on its way.'
      end;
      notification_type := 'order_shipping';
    elsif new.status = 'completed' then
      notification_title := 'Your order has been delivered';
      notification_message := 'Your order is marked as completed. Thank you for shopping with LNR Cycle Center.';
      notification_type := 'order_completed';
    elsif new.status = 'cancelled' then
      notification_title := 'Your order was cancelled';
      notification_message := 'Your order status has been updated to cancelled. Contact the shop if you need help.';
      notification_type := 'order_cancelled';
    end if;
  elsif new.payment_status is distinct from old.payment_status then
    if new.payment_status = 'paid' then
      notification_title := 'Your payment was approved';
      notification_message := 'Your payment for this order has been verified.';
      notification_type := 'order_payment_approved';
    elsif new.payment_status = 'rejected' then
      notification_title := 'Your payment needs attention';
      notification_message := 'Your submitted payment could not be verified. Open your order to review the next steps.';
      notification_type := 'order_payment_rejected';
    end if;
  end if;

  if notification_title is not null then
    insert into public.customer_notifications (
      customer_id, section, notification_type, title, message, href, order_id
    ) values (
      new.customer_id, 'orders', notification_type, notification_title,
      notification_message, '/profile?tab=orders', new.id
    );
  end if;

  return new;
end;
$$;

drop trigger if exists orders_notify_customer_update on public.orders;
create trigger orders_notify_customer_update
  after update of status, payment_status on public.orders
  for each row execute function public.notify_customer_order_update();

create or replace function public.notify_customer_registration_update()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  notification_title text;
  notification_message text;
  notification_type text;
begin
  if tg_op = 'INSERT' then
    if new.status = 'registered' and new.payment_status = 'paid' then
      notification_title := 'Your event ticket is ready';
      notification_message := 'Your registration is confirmed. Your event ticket is ready to view.';
      notification_type := 'ticket_ready';
    end if;
  elsif new.status is distinct from old.status and new.status = 'cancelled' then
    notification_title := 'Your event registration was cancelled';
    notification_message := 'Your registration has been cancelled.';
    notification_type := 'ticket_cancelled';
  elsif new.payment_status is distinct from old.payment_status then
    if new.payment_status = 'paid' then
      notification_title := 'Your event ticket is ready';
      notification_message := 'Your event payment has been approved and your registration is confirmed.';
      notification_type := 'ticket_ready';
    elsif new.payment_status = 'rejected' then
      notification_title := 'Your event payment needs attention';
      notification_message := 'Your submitted event payment could not be verified. Open your ticket to review the next steps.';
      notification_type := 'ticket_payment_rejected';
    end if;
  end if;

  if notification_title is not null then
    insert into public.customer_notifications (
      customer_id, section, notification_type, title, message, href, registration_id
    ) values (
      new.customer_id, 'events', notification_type, notification_title,
      notification_message, '/my-events/' || new.registration_code, new.id
    );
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
  after update of status, payment_status on public.event_registrations
  for each row execute function public.notify_customer_registration_update();

create or replace function public.notify_customers_event_cancelled()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status = 'cancelled' and old.status is distinct from new.status then
    insert into public.customer_notifications (
      customer_id, section, notification_type, title, message, href, registration_id
    )
    select
      r.customer_id,
      'events',
      'event_cancelled',
      'Event cancelled: ' || new.title,
      'The event organizer has cancelled this event. Please review your registration for details.',
      '/my-events/' || r.registration_code,
      r.id
    from public.event_registrations r
    where r.event_id = new.id
      and r.status = 'registered';
  end if;

  return new;
end;
$$;

drop trigger if exists events_notify_customers_cancelled on public.events;
create trigger events_notify_customers_cancelled
  after update of status on public.events
  for each row execute function public.notify_customers_event_cancelled();

commit;
