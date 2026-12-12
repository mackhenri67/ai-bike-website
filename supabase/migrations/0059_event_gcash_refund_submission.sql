-- Submit event GCash refund destinations through a locked, server-side validation path.
-- This mirrors the order refund submission workflow for registrations cancelled
-- while their GCash proof is still awaiting admin approval.

begin;

create or replace function public.lnr_submit_customer_event_gcash_refund_details(
  p_registration uuid,
  p_user uuid,
  p_gcash_name text,
  p_gcash_number text,
  p_gcash_qr_path text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_registration public.event_registrations%rowtype;
begin
  if char_length(trim(coalesce(p_gcash_name, ''))) not between 2 and 120 then
    raise exception 'Enter the name registered to your GCash account.';
  end if;

  if char_length(regexp_replace(coalesce(p_gcash_number, ''), '[^0-9]', '', 'g')) not between 7 and 15 then
    raise exception 'Enter a valid GCash mobile number.';
  end if;

  select *
    into v_registration
    from public.event_registrations
   where id = p_registration
   for update;

  if not found
     or not exists (
       select 1
         from public.customers
        where id = v_registration.customer_id
          and auth_user_id = p_user
          and status = 'active'
     )
     or public.lnr_is_admin(p_user) then
    raise exception 'Registration not available for your account.';
  end if;

  if v_registration.status <> 'registered'
     or v_registration.attendance_status = 'completed' then
    raise exception 'Only an active event registration can be placed in Returns / Refunds.';
  end if;

  if lower(trim(coalesce(v_registration.payment_method, ''))) <> 'gcash'
     or coalesce(v_registration.amount_paid, 0) <= 0 then
    raise exception 'A paid GCash event registration is required for this refund workflow.';
  end if;

  -- A customer may request cancellation before payment approval, but only
  -- after a proof image has actually been submitted. A verified payment also
  -- qualifies. A generic pending registration without proof does not.
  if not (
    lower(trim(coalesce(v_registration.payment_status, ''))) in ('paid', 'refunded', 'approved', 'verified', 'success', 'successful')
    or (
      lower(trim(coalesce(v_registration.payment_status, ''))) in ('pending', 'pending_verification', 'awaiting_verification', 'submitted', 'processing')
      and nullif(trim(coalesce(v_registration.proof_screenshot_url, '')), '') is not null
    )
  ) then
    raise exception 'A submitted or verified GCash payment is required before requesting a refund.';
  end if;

  if p_gcash_qr_path is not null
     and (
       p_gcash_qr_path like '%..%'
       or p_gcash_qr_path like '%://%'
       or split_part(p_gcash_qr_path, '/', 1) <> 'customers'
       or split_part(p_gcash_qr_path, '/', 2) <> v_registration.customer_id::text
       or split_part(p_gcash_qr_path, '/', 3) <> 'events'
       or split_part(p_gcash_qr_path, '/', 4) <> p_registration::text
       or split_part(p_gcash_qr_path, '/', 5) <> 'qr'
     ) then
    raise exception 'Invalid customer GCash QR image path.';
  end if;

  begin
    insert into public.event_gcash_refund_details (
      registration_id,
      customer_id,
      gcash_name,
      gcash_number,
      gcash_qr_path
    ) values (
      p_registration,
      v_registration.customer_id,
      trim(p_gcash_name),
      trim(p_gcash_number),
      p_gcash_qr_path
    );
  exception
    when unique_violation then
      raise exception 'Your GCash refund details have already been submitted and cannot be changed. Contact LNR Cycle Center through Messages if a correction is needed.';
  end;

  -- Leave the registration active in its temporary Returns / Refunds state.
  -- Admin payment review happens next; the registration is marked Cancelled
  -- only after the refund transfer receipt is uploaded and recorded.
end;
$$;

revoke all on function public.lnr_submit_customer_event_gcash_refund_details(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.lnr_submit_customer_event_gcash_refund_details(uuid, uuid, text, text, text) to service_role;

commit;
