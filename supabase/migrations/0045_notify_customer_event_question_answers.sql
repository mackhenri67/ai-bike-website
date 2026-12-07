-- Notify the customer who asked a question when LNR Cycle Center posts an answer.
-- Requires 0044_event_public_questions_answers.sql and the notification columns
-- introduced by 0039_event_communication_hub.sql.

begin;

create or replace function public.notify_customer_event_question_answered()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_question public.event_questions%rowtype;
  v_event public.events%rowtype;
  v_customer public.customers%rowtype;
begin
  -- Customer-to-customer answers remain public but do not create shop-answer notices.
  if new.author_role is distinct from 'admin' then
    return new;
  end if;

  select * into v_question
  from public.event_questions
  where id = new.question_id;

  if not found or v_question.author_user_id is null then
    return new;
  end if;

  select * into v_event
  from public.events
  where id = v_question.event_id;

  if not found or v_event.status <> 'published' then
    return new;
  end if;

  -- Resolve the asker back to their active customer account. Never notify every
  -- event registrant or the admin; only the person who posted this question.
  select * into v_customer
  from public.customers
  where auth_user_id = v_question.author_user_id
    and status = 'active'
  limit 1;

  if not found then
    return new;
  end if;

  insert into public.customer_notifications (
    customer_id,
    section,
    notification_type,
    title,
    message,
    href,
    event_id,
    dedupe_key
  ) values (
    v_customer.id,
    'events',
    'event_question_answered',
    'Your event question has been answered',
    'LNR Cycle Center replied to your question about ' || v_event.title || '. Open the event discussion to read the answer.',
    '/events/' || v_event.slug || '#event-questions',
    v_event.id,
    'event-question-answer:' || new.id::text
  )
  on conflict (dedupe_key) do nothing;

  return new;
end;
$$;

revoke all on function public.notify_customer_event_question_answered()
  from public, anon, authenticated;
grant execute on function public.notify_customer_event_question_answered()
  to service_role;

drop trigger if exists event_question_admin_answer_notify_customer
  on public.event_question_answers;
create trigger event_question_admin_answer_notify_customer
  after insert on public.event_question_answers
  for each row
  execute function public.notify_customer_event_question_answered();

commit;
