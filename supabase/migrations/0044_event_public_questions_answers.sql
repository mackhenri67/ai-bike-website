-- Public event questions and answers. Access is routed through authenticated
-- server handlers only; direct browser table access is intentionally denied.
begin;
create table if not exists public.event_questions (
 id uuid primary key default gen_random_uuid(),
 event_id uuid not null references public.events(id) on delete cascade,
 author_user_id uuid references auth.users(id) on delete set null,
 author_name text not null check(char_length(btrim(author_name)) between 1 and 80),
 body text not null check(char_length(btrim(body)) between 5 and 1200),
 created_at timestamptz not null default now()
);
create index if not exists event_questions_event_created_idx on public.event_questions(event_id,created_at desc,id desc);
create index if not exists event_questions_author_created_idx on public.event_questions(author_user_id,created_at desc);
create table if not exists public.event_question_answers (
 id uuid primary key default gen_random_uuid(),
 question_id uuid not null references public.event_questions(id) on delete cascade,
 author_user_id uuid references auth.users(id) on delete set null,
 author_name text not null check(char_length(btrim(author_name)) between 1 and 80),
 author_role text not null check(author_role in ('customer','admin')),
 body text not null check(char_length(btrim(body)) between 2 and 1200),
 created_at timestamptz not null default now()
);
create index if not exists event_question_answers_question_created_idx on public.event_question_answers(question_id,created_at asc,id asc);
create index if not exists event_question_answers_author_created_idx on public.event_question_answers(author_user_id,created_at desc);
alter table public.event_questions enable row level security;
alter table public.event_question_answers enable row level security;
revoke all on public.event_questions,public.event_question_answers from public,anon,authenticated;
grant all on public.event_questions,public.event_question_answers to service_role;
commit;
