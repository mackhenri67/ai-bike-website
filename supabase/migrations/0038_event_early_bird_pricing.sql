-- LnR Cycle Center: optional early-bird fees with registration-count and/or time cutoffs.
-- Apply after 0037_chat_away_message.sql.
--
-- The fee is selected inside the registration RPC while the event row is
-- locked. The resulting amount is stored in event_registrations.amount_paid
-- and remains unchanged if the offer expires after the customer registers.
-- The count is historical: cancellations do not reopen early-bird slots.

begin;

alter table public.events
  add column if not exists early_bird_enabled boolean not null default false,
  add column if not exists early_bird_registration_limit integer,
  add column if not exists early_bird_deadline timestamptz,
  add column if not exists early_bird_registrations_used integer not null default 0;

update public.events as e
set early_bird_registrations_used = (
  select count(*)::integer
  from public.event_registrations as r
  where r.event_id = e.id
);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'events_early_bird_registration_limit_check'
      and conrelid = 'public.events'::regclass
  ) then
    alter table public.events
      add constraint events_early_bird_registration_limit_check
      check (early_bird_registration_limit is null or early_bird_registration_limit > 0);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'events_early_bird_registrations_used_check'
      and conrelid = 'public.events'::regclass
  ) then
    alter table public.events
      add constraint events_early_bird_registrations_used_check
      check (early_bird_registrations_used >= 0);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'events_early_bird_cutoff_check'
      and conrelid = 'public.events'::regclass
  ) then
    alter table public.events
      add constraint events_early_bird_cutoff_check
      check (
        not early_bird_enabled
        or early_bird_registration_limit is not null
        or early_bird_deadline is not null
      );
  end if;
end;
$$;

create or replace function public.lnr_register_event(
  p_user uuid,
  p_event uuid,
  p_rider text,
  p_plate text,
  p_category text
)
returns jsonb
language plpgsql
set search_path = public, pg_temp
as $$
declare
  c public.customers%rowtype;
  e public.events%rowtype;
  v_category text;
  v_selected jsonb;
  v_regular_price numeric(10,2);
  v_early_bird_price numeric(10,2);
  v_amount numeric(10,2);
  v_count_limit_active boolean;
  v_time_limit_active boolean;
  code text;
begin
  select * into c
  from public.customers
  where auth_user_id = p_user and status = 'active';

  if not found or public.lnr_is_admin(p_user) then
    raise exception 'Sign in with an active customer account.';
  end if;

  if nullif(trim(p_rider), '') is null
     or length(trim(p_rider)) > 150
     or length(coalesce(p_plate, '')) > 60
     or length(coalesce(p_category, '')) > 100 then
    raise exception 'Check the rider details.';
  end if;

  -- Serialize reservations for this event so the final discounted slot is
  -- assigned to only one registration.
  select * into e from public.events where id = p_event for update;
  if not found then raise exception 'Event not found.'; end if;

  select registration_code into code
  from public.event_registrations
  where event_id = p_event and customer_id = c.id and status = 'registered';
  if found then
    raise exception 'You already have an active registration for this event. Open My Events to view or cancel your ticket before signing up again.';
  end if;

  if e.status <> 'published' or e.event_date <= now() then
    raise exception 'This event is not open for registration.';
  end if;

  v_early_bird_price := null;

  if jsonb_array_length(coalesce(e.registration_categories, '[]'::jsonb)) > 0 then
    if nullif(trim(p_category), '') is null then
      raise exception 'Choose the registration category you want to join.';
    end if;

    select item into v_selected
    from jsonb_array_elements(e.registration_categories) as options(item)
    where lower(trim(coalesce(item->>'name', ''))) = lower(trim(p_category))
    limit 1;

    if v_selected is null then
      raise exception 'The selected registration category is no longer available. Please reload the event and choose again.';
    end if;

    if jsonb_typeof(v_selected->'price') is distinct from 'number'
       or nullif(trim(coalesce(v_selected->>'name', '')), '') is null
       or length(trim(v_selected->>'name')) > 60 then
      raise exception 'The selected registration category has invalid configuration.';
    end if;

    v_regular_price := (v_selected->>'price')::numeric;
    if v_regular_price < 0 or v_regular_price > 99999999.99 then
      raise exception 'The selected registration fee is outside the supported range.';
    end if;

    if v_selected ? 'early_bird_price'
       and v_selected->'early_bird_price' <> 'null'::jsonb then
      if jsonb_typeof(v_selected->'early_bird_price') is distinct from 'number' then
        raise exception 'The selected early-bird fee has invalid configuration.';
      end if;
      v_early_bird_price := (v_selected->>'early_bird_price')::numeric;
      if v_early_bird_price < 0 or v_early_bird_price >= v_regular_price then
        raise exception 'The selected early-bird fee must be lower than its regular fee.';
      end if;
    end if;

    v_category := trim(v_selected->>'name');
  else
    -- Backward compatibility for events without configured registration categories.
    v_category := coalesce(nullif(trim(p_category), ''), e.category);
    v_regular_price := e.price;
  end if;

  v_amount := v_regular_price;
  if e.early_bird_enabled and v_early_bird_price is not null then
    v_count_limit_active := e.early_bird_registration_limit is null
      or e.early_bird_registrations_used < e.early_bird_registration_limit;
    v_time_limit_active := e.early_bird_deadline is null
      or now() < e.early_bird_deadline;

    if v_count_limit_active and v_time_limit_active then
      v_amount := v_early_bird_price;
    end if;
  end if;

  code := 'EVR-' || extract(year from now()) || '-' || upper(replace(gen_random_uuid()::text, '-', ''));

  insert into public.event_registrations (
    registration_code, event_id, customer_id, customer_name, customer_email,
    customer_phone, rider_name, plate_number, category, amount_paid,
    payment_method, payment_status, status
  ) values (
    code, e.id, c.id, c.full_name, c.email, c.phone, trim(p_rider),
    nullif(trim(p_plate), ''), v_category, v_amount, 'gcash',
    case when v_amount = 0 then 'paid' else 'pending' end, 'registered'
  );

  -- Count every successful sign-up, including later-cancelled tickets. The
  -- counter is intentionally not reduced by the cancellation trigger.
  update public.events
  set early_bird_registrations_used = early_bird_registrations_used + 1
  where id = e.id;

  return jsonb_build_object('registrationCode', code, 'paymentMethod', 'gcash');
end;
$$;

create or replace function public.lnr_register_event_with_contact_v2(
  p_user uuid,
  p_event uuid,
  p_rider text,
  p_emergency_name text,
  p_emergency_phone text,
  p_category text
)
returns jsonb
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_result jsonb;
  v_phone_digits text;
  v_emergency_legacy text;
begin
  if p_emergency_name is null
     or length(trim(p_emergency_name)) < 2
     or length(trim(p_emergency_name)) > 120
     or p_emergency_name !~ '[[:alpha:]]' then
    raise exception 'Enter a valid emergency contact name.';
  end if;

  v_phone_digits := regexp_replace(coalesce(p_emergency_phone, ''), '[^0-9]', '', 'g');
  if p_emergency_phone is null
     or length(trim(p_emergency_phone)) > 30
     or length(v_phone_digits) not between 7 and 15 then
    raise exception 'Enter a valid emergency contact phone number.';
  end if;

  -- The underlying RPC selects and stores the authoritative early-bird or
  -- regular price. Do not overwrite amount_paid with a client-side fee.
  v_result := public.lnr_register_event(
    p_user, p_event, p_rider, null, p_category
  );

  v_emergency_legacy := trim(p_emergency_name) || ' · ' || trim(p_emergency_phone);

  update public.event_registrations as r
  set emergency_contact_name = trim(p_emergency_name),
      emergency_contact_phone = trim(p_emergency_phone),
      emergency_contact = v_emergency_legacy
  where r.registration_code = v_result ->> 'registrationCode'
    and exists (
      select 1 from public.customers c
      where c.id = r.customer_id and c.auth_user_id = p_user
    );

  if not found then
    raise exception 'Registration not available for your account.';
  end if;

  return v_result;
end;
$$;

revoke all on function public.lnr_register_event(uuid, uuid, text, text, text)
  from public, anon, authenticated;
grant execute on function public.lnr_register_event(uuid, uuid, text, text, text)
  to service_role;

revoke all on function public.lnr_register_event_with_contact_v2(uuid, uuid, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.lnr_register_event_with_contact_v2(uuid, uuid, text, text, text, text)
  to service_role;

commit;
