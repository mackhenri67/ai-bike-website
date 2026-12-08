begin;

-- Append-only audit history for actions performed by Store Staff.
-- Records contain a snapshot of the staff name/email so history remains
-- understandable even if the account is later disabled or renamed.
create table if not exists public.admin_staff_activity (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete set null,
  actor_name text not null,
  actor_email text,
  actor_role text not null default 'staff' check (actor_role = 'staff'),
  action text not null,
  description text not null,
  entity_type text,
  entity_id text,
  entity_label text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists admin_staff_activity_created_at_idx
  on public.admin_staff_activity (created_at desc);
create index if not exists admin_staff_activity_actor_created_at_idx
  on public.admin_staff_activity (actor_id, created_at desc);
create index if not exists admin_staff_activity_action_created_at_idx
  on public.admin_staff_activity (action, created_at desc);

alter table public.admin_staff_activity enable row level security;

-- All reads and writes go through trusted server-side service-role code.
-- Authenticated staff and customers cannot inspect or tamper with the log.
revoke all on table public.admin_staff_activity from public, anon, authenticated;
grant select, insert on table public.admin_staff_activity to service_role;

comment on table public.admin_staff_activity is
  'Audit history of successful Store Staff actions and admin-workspace page visits.';

commit;
