-- LNR Cycle Center — remove staff work queue, notifications, and availability
-- Keeps staff dashboard metrics, read-only inventory, and Account Activity.

begin;

drop trigger if exists orders_notify_staff_new_order on public.orders;
drop trigger if exists gcash_payments_notify_staff_pending on public.gcash_payments;
drop trigger if exists chat_messages_notify_staff_customer on public.chat_messages;
drop trigger if exists event_registrations_notify_staff on public.event_registrations;
drop trigger if exists return_requests_notify_staff_insert on public.return_requests;
drop trigger if exists return_requests_notify_staff_status on public.return_requests;

-- Dropping the assignment table also removes its assignment-notification trigger.
drop table if exists public.admin_order_assignments cascade;
drop table if exists public.admin_order_internal_notes cascade;
drop table if exists public.admin_staff_presence cascade;
drop table if exists public.admin_staff_notifications cascade;

drop function if exists public.lnr_notify_staff_new_order();
drop function if exists public.lnr_notify_staff_pending_gcash();
drop function if exists public.lnr_notify_staff_customer_message();
drop function if exists public.lnr_notify_staff_event_registration();
drop function if exists public.lnr_notify_staff_return_update();
drop function if exists public.lnr_notify_staff_order_assignment();
drop function if exists public.lnr_notify_active_staff(text, text, text, text, text, text, uuid);

commit;
