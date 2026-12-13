-- Customer-controlled handoff between the AI assistant and the LNR shop team.
begin;

alter table public.chat_conversations
  add column if not exists human_support_requested_at timestamptz;

create or replace function public.lnr_chat_set_human_support_mode(
  p_user uuid,
  p_conversation uuid,
  p_requested boolean,
  p_client uuid
)
returns jsonb
language plpgsql
set search_path=public,pg_temp
as $$
declare
  v_customer_id uuid;
  c public.chat_conversations%rowtype;
  m public.chat_messages%rowtype;
  message_body text;
begin
  v_customer_id := public.lnr_chat_actor(p_user, false);
  if p_client is null or p_requested is null then
    raise exception 'Invalid human support request.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user::text, 17));

  if p_conversation is null then
    insert into public.chat_conversations(customer_id)
    values(v_customer_id)
    on conflict(customer_id) do update set customer_id = excluded.customer_id
    returning * into c;
  else
    select * into c
    from public.chat_conversations
    where id = p_conversation and chat_conversations.customer_id = v_customer_id
    for update;
  end if;

  if c.id is null then
    raise exception 'Conversation not available.';
  end if;

  message_body := case
    when p_requested then 'I would like to speak with a human representative.'
    else 'I would like to use the AI assistant again.'
  end;

  select * into m
  from public.chat_messages
  where sender_user_id = p_user and client_id = p_client;

  if found then
    if m.conversation_id <> c.id or m.body <> message_body or m.sender_role <> 'customer' then
      raise exception 'Use a new reference for a different support request.';
    end if;
  else
    if (
      select count(*) from public.chat_messages
      where sender_user_id = p_user and created_at > now() - interval '1 minute'
    ) >= 30 then
      raise exception 'Too many messages. Please wait a minute and try again.';
    end if;

    insert into public.chat_messages(
      conversation_id, sender_user_id, sender_role, body, client_id, created_at
    )
    values(
      c.id, p_user, 'customer', message_body, p_client, clock_timestamp()
    )
    returning * into m;
  end if;

  update public.chat_conversations
  set human_support_requested_at = case
        when p_requested then coalesce(human_support_requested_at, clock_timestamp())
        else null
      end,
      last_message_id = m.id,
      last_message_at = m.created_at
  where id = c.id;

  if p_requested then
    perform public.lnr_chat_maybe_send_away_reply(c.id);
  end if;

  select * into c from public.chat_conversations where id = c.id;

  return jsonb_build_object(
    'conversation_id', c.id,
    'message', jsonb_build_object(
      'id', m.id::text,
      'sender_role', m.sender_role,
      'body', m.body,
      'created_at', m.created_at,
      'client_id', m.client_id,
      'automated', m.is_automated
    ),
    'human_support_requested_at', c.human_support_requested_at
  );
end;
$$;

revoke all on function public.lnr_chat_set_human_support_mode(uuid, uuid, boolean, uuid)
  from public, anon, authenticated;
grant execute on function public.lnr_chat_set_human_support_mode(uuid, uuid, boolean, uuid)
  to service_role;

commit;
