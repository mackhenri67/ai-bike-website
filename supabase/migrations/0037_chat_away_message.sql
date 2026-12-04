-- Scheduled customer-chat away replies. Requires chat migrations 0017/0018 and shop settings 0028.
begin;

alter table public.shop_settings
  add column if not exists away_message_enabled boolean not null default false,
  add column if not exists away_message text not null default 'Thanks for contacting LNR Cycle Center. We are currently away and will reply as soon as we are available.',
  add column if not exists away_start_time time without time zone not null default '18:00',
  add column if not exists away_end_time time without time zone not null default '08:00';

alter table public.shop_settings
  drop constraint if exists shop_settings_away_message_check;
alter table public.shop_settings
  add constraint shop_settings_away_message_check
  check (
    char_length(btrim(away_message)) <= 1000
    and (
      not away_message_enabled
      or (char_length(btrim(away_message)) > 0 and away_start_time <> away_end_time)
    )
  );

alter table public.chat_conversations
  add column if not exists away_reply_period text;

alter table public.chat_messages
  add column if not exists is_automated boolean not null default false;

create or replace function public.lnr_chat_message_json(m public.chat_messages)
returns jsonb
language sql
stable
set search_path=public,pg_temp
as $$
  select jsonb_build_object(
    'id',m.id::text,
    'sender_role',m.sender_role,
    'body',m.body,
    'created_at',m.created_at,
    'client_id',m.client_id,
    'automated',m.is_automated,
    'image',(
      select jsonb_build_object('id',a.id,'name',a.file_name,'mime_type',a.mime_type,'byte_size',a.byte_size)
      from public.chat_attachments a
      where a.id=m.attachment_id and a.ready and not a.discarded
    )
  );
$$;

create or replace function public.lnr_set_chat_away_message_settings(
  p_admin uuid,
  p_enabled boolean,
  p_message text,
  p_start_time time without time zone,
  p_end_time time without time zone
)
returns jsonb
language plpgsql
set search_path=public,pg_temp
as $$
declare message_value text := btrim(coalesce(p_message, ''));
begin
  if p_admin is null or not public.lnr_is_admin(p_admin) then
    raise exception 'Administrator access required.';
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

-- One automatic reply per customer conversation per configured away window.
-- The period key uses the window's starting date, so overnight schedules remain
-- one continuous window across midnight. The end time is exclusive.
create or replace function public.lnr_chat_maybe_send_away_reply(p_conversation uuid)
returns void
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  setting_row public.shop_settings%rowtype;
  local_now timestamp without time zone;
  local_clock time without time zone;
  period_date date;
  period_key text;
  previous_period text;
  away_id bigint;
  away_created_at timestamptz;
begin
  select * into setting_row
  from public.shop_settings
  where id = true;

  if not found
     or not setting_row.away_message_enabled
     or btrim(coalesce(setting_row.away_message, '')) = ''
     or setting_row.away_start_time = setting_row.away_end_time then
    return;
  end if;

  local_now := clock_timestamp() at time zone 'Asia/Manila';
  local_clock := local_now::time;

  if setting_row.away_start_time < setting_row.away_end_time then
    if local_clock < setting_row.away_start_time
       or local_clock >= setting_row.away_end_time then
      return;
    end if;
    period_date := local_now::date;
  else
    if local_clock >= setting_row.away_start_time then
      period_date := local_now::date;
    elsif local_clock < setting_row.away_end_time then
      period_date := local_now::date - 1;
    else
      return;
    end if;
  end if;

  period_key :=
    to_char(period_date, 'YYYY-MM-DD') || '|' ||
    to_char(setting_row.away_start_time, 'HH24:MI') || '|' ||
    to_char(setting_row.away_end_time, 'HH24:MI');

  select away_reply_period into previous_period
  from public.chat_conversations
  where id = p_conversation
  for update;

  if not found or previous_period is not distinct from period_key then
    return;
  end if;

  insert into public.chat_messages(
    conversation_id, sender_user_id, sender_role, body, client_id, created_at, is_automated
  )
  values (
    p_conversation, null, 'admin', btrim(setting_row.away_message),
    gen_random_uuid(), clock_timestamp(), true
  )
  returning id, created_at into away_id, away_created_at;

  update public.chat_conversations
  set away_reply_period = period_key,
      last_message_id = away_id,
      last_message_at = away_created_at
  where id = p_conversation;
end;
$$;

-- Keep the existing image/text validation, idempotency, and spam protection.
-- The new away reply runs only after a newly inserted customer message.
create or replace function public.lnr_chat_send_with_image(
  p_user uuid,
  p_admin boolean,
  p_conversation uuid,
  p_body text,
  p_client uuid,
  p_image uuid default null
)
returns jsonb
language plpgsql
set search_path=public,pg_temp
as $$
declare
  cid uuid;
  c public.chat_conversations%rowtype;
  m public.chat_messages%rowtype;
  a public.chat_attachments%rowtype;
  body_value text := btrim(coalesce(p_body,''));
begin
  cid := public.lnr_chat_actor(p_user,p_admin);
  if p_client is null or length(body_value)>2000 or (length(body_value)=0 and p_image is null) then
    raise exception 'Enter a message or choose an image.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user::text,17));

  if p_admin then
    select * into c from public.chat_conversations where id=p_conversation for update;
  else
    if p_conversation is not null and not exists(
      select 1 from public.chat_conversations where id=p_conversation and customer_id=cid
    ) then
      raise exception 'Conversation not available.';
    end if;
    insert into public.chat_conversations(customer_id)
    values(cid)
    on conflict(customer_id) do update set customer_id=excluded.customer_id
    returning * into c;
  end if;

  if c.id is null then
    raise exception 'Conversation not available.';
  end if;

  select * into m
  from public.chat_messages
  where sender_user_id=p_user and client_id=p_client;

  if found then
    if m.conversation_id<>c.id or m.body<>body_value or m.attachment_id is distinct from p_image then
      raise exception 'Use a new reference for a different message.';
    end if;
  else
    if p_image is not null then
      select * into a from public.chat_attachments where id=p_image for update;
      if a.id is null or a.owner_user_id<>p_user or a.conversation_id<>c.id
         or not a.ready or a.discarded
         or exists(select 1 from public.chat_messages where attachment_id=p_image) then
        raise exception 'Image is not available for this conversation.';
      end if;
    end if;

    if (
      select count(*) from public.chat_messages
      where sender_user_id=p_user and created_at>now()-interval '1 minute'
    ) >= 30 then
      raise exception 'Too many messages. Please wait a minute and try again.';
    end if;

    insert into public.chat_messages(
      conversation_id,sender_user_id,sender_role,body,client_id,attachment_id,created_at
    )
    values(
      c.id,p_user,case when p_admin then 'admin' else 'customer' end,
      body_value,p_client,p_image,clock_timestamp()
    )
    returning * into m;

    update public.chat_conversations
    set last_message_id=m.id,last_message_at=m.created_at
    where id=c.id;

    if not p_admin then
      perform public.lnr_chat_maybe_send_away_reply(c.id);
    end if;
  end if;

  return jsonb_build_object(
    'conversation_id',c.id,
    'message',public.lnr_chat_message_json(m)
  );
end;
$$;


create or replace function public.lnr_chat_inbox(
  p_user uuid,
  p_before_time timestamptz default null,
  p_before_id uuid default null,
  p_query text default '',
  p_summary boolean default false
)
returns jsonb
language plpgsql
stable
set search_path=public,pg_temp
as $$
declare
  items jsonb;
  more boolean;
  unread integer;
begin
  perform public.lnr_chat_actor(p_user,true);

  if (p_before_time is null)<>(p_before_id is null)
     or length(coalesce(p_query,''))>80 then
    raise exception 'Invalid inbox filter.';
  end if;

  select count(*)::integer into unread
  from public.chat_messages m
  join public.chat_conversations c on c.id=m.conversation_id
  where m.sender_role='customer' and m.id>c.admin_last_read_id;

  if p_summary then
    return jsonb_build_object('unread_count',unread);
  end if;

  with page as (
    select c.*,u.full_name,u.email,m.body,m.sender_role,m.is_automated
    from public.chat_conversations c
    join public.customers u on u.id=c.customer_id
    join public.chat_messages m on m.id=c.last_message_id
    where (p_before_time is null or (c.last_message_at,c.id)<(p_before_time,p_before_id))
      and (
        coalesce(p_query,'')=''
        or u.full_name ilike '%'||p_query||'%'
        or u.email ilike '%'||p_query||'%'
      )
    order by c.last_message_at desc,c.id desc
    limit 31
  ),
  visible as (
    select * from page
    order by last_message_at desc,id desc
    limit 30
  )
  select
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',v.id,
        'customer_name',v.full_name,
        'customer_email',v.email,
        'last_message',case when v.body='' then 'Image' else left(v.body,100) end,
        'last_sender',v.sender_role,
        'last_automated',v.is_automated,
        'last_message_at',v.last_message_at,
        'unread_count',(
          select count(*)
          from public.chat_messages m
          where m.conversation_id=v.id
            and m.sender_role='customer'
            and m.id>v.admin_last_read_id
        )
      ) order by v.last_message_at desc,v.id desc)
      from visible v
    ),'[]'::jsonb),
    (select count(*)>30 from page)
  into items,more;

  return jsonb_build_object(
    'conversations',items,
    'has_more',more,
    'unread_count',unread
  );
end;
$$;

revoke all on function public.lnr_set_chat_away_message_settings(uuid,boolean,text,time without time zone,time without time zone),
  public.lnr_chat_maybe_send_away_reply(uuid),
  public.lnr_chat_send_with_image(uuid,boolean,uuid,text,uuid,uuid),
  public.lnr_chat_message_json(public.chat_messages)
from public,anon,authenticated;

grant execute on function public.lnr_set_chat_away_message_settings(uuid,boolean,text,time without time zone,time without time zone),
  public.lnr_chat_maybe_send_away_reply(uuid),
  public.lnr_chat_send_with_image(uuid,boolean,uuid,text,uuid,uuid),
  public.lnr_chat_message_json(public.chat_messages)
to service_role;

commit;
