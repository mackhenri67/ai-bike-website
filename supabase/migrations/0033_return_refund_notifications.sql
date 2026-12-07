-- Notify customers when their return/refund request moves through the review process.
-- Apply after 0032_customer_notifications.sql (and after return migrations 0024/0025).

begin;

alter table public.customer_notifications
  add column if not exists return_request_id uuid
  references public.return_requests(id) on delete cascade;

create index if not exists customer_notifications_return_request_idx
  on public.customer_notifications(return_request_id)
  where return_request_id is not null;

create or replace function public.notify_customer_return_update()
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
    if new.status = 'pending' then
      notification_title := 'Return/refund request received';
      notification_message := 'Your return/refund request has been submitted and is awaiting review by LNR Cycle Center.';
      notification_type := 'return_submitted';
    end if;
  elsif new.status is distinct from old.status then
    if new.status = 'approved' then
      notification_title := 'Your return request was approved';
      notification_message := 'Your request was approved. Open My Orders to choose rider pickup or store drop-off.';
      notification_type := 'return_approved';
    elsif new.status = 'rejected' then
      notification_title := 'Your return request was rejected';
      notification_message := coalesce(
        nullif(btrim(new.review_note), ''),
        'Your return request was not approved. Open My Orders to review the request.'
      );
      notification_type := 'return_rejected';
    elsif new.status = 'received' then
      notification_title := 'Your returned item was received';
      notification_message := 'LNR Cycle Center has marked your returned item as received. Your refund has not yet been recorded.';
      notification_type := 'return_received';
    elsif new.status = 'refunded' then
      notification_title := 'Your refund has been recorded';
      notification_message := 'Your refund has been marked as completed by LNR Cycle Center.'
        || case
          when nullif(btrim(new.refund_reference), '') is not null
            then ' Reference: ' || btrim(new.refund_reference)
          else ''
        end;
      notification_type := 'refund_completed';
    end if;
  end if;

  if notification_title is not null then
    insert into public.customer_notifications (
      customer_id,
      section,
      notification_type,
      title,
      message,
      href,
      order_id,
      return_request_id
    ) values (
      new.customer_id,
      'orders',
      notification_type,
      notification_title,
      notification_message,
      '/profile?tab=orders',
      new.order_id,
      new.id
    );
  end if;

  return new;
end;
$$;

drop trigger if exists return_requests_notify_customer_insert on public.return_requests;
create trigger return_requests_notify_customer_insert
  after insert on public.return_requests
  for each row execute function public.notify_customer_return_update();

drop trigger if exists return_requests_notify_customer_status on public.return_requests;
create trigger return_requests_notify_customer_status
  after update of status on public.return_requests
  for each row execute function public.notify_customer_return_update();

commit;
