-- Customer cancellation is limited to the initial Pending stage and the exact
-- 72-hour return window measured from the order's recorded delivery/completion.
begin;

create or replace function public.lnr_customer_cancel_return(
  p_user uuid,
  p_request uuid
)
returns jsonb
language plpgsql
set search_path = public, pg_temp
as $$
declare
  cid uuid;
  r public.return_requests%rowtype;
  o public.orders%rowtype;
  checked_at timestamptz;
begin
  cid := public.lnr_return_customer(p_user);

  select * into r
    from public.return_requests
   where id = p_request
     and customer_id = cid
   for update;

  if r.id is null then
    raise exception 'Return/refund request not found.';
  end if;

  if r.status <> 'pending' then
    raise exception 'A return/refund request can only be cancelled while it is Pending and awaiting the shop''s first review.';
  end if;

  select * into o
    from public.orders
   where id = r.order_id
     and customer_id = cid
   for update;

  if o.id is null
     or o.status <> 'completed'
     or o.completed_at is null then
    raise exception 'Cancellation is available only for an order with a recorded delivery or pickup completion.';
  end if;

  checked_at := clock_timestamp();
  if checked_at < o.completed_at
     or checked_at >= o.completed_at + interval '72 hours' then
    raise exception 'The 72-hour return window has expired. This request can no longer be cancelled by the customer.';
  end if;

  update public.return_requests
     set status = 'cancelled',
         updated_at = checked_at
   where id = r.id
   returning * into r;

  insert into public.return_request_events(request_id,actor_id,actor_role,status,note)
  values (r.id,p_user,'customer','cancelled','Cancelled by customer while Pending and within the 72-hour return window.');

  return to_jsonb(r);
end;
$$;

revoke all on function public.lnr_customer_cancel_return(uuid,uuid) from public, anon, authenticated;
grant execute on function public.lnr_customer_cancel_return(uuid,uuid) to service_role;

commit;
