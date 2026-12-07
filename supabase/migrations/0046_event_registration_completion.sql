-- LNR Cycle Center — event ticket completion / QR check-in.
-- Apply after migration 0045. Registration payment and registration status
-- remain separate from attendance so completed tickets stay included in sales.

begin;

alter table public.event_registrations
  add column if not exists attendance_status text not null default 'not_checked_in',
  add column if not exists completed_at timestamptz,
  add column if not exists completed_by uuid references auth.users (id) on delete set null;

alter table public.event_registrations
  drop constraint if exists event_registrations_attendance_status_check;

alter table public.event_registrations
  add constraint event_registrations_attendance_status_check
  check (attendance_status in ('not_checked_in', 'completed'));

create index if not exists event_registrations_attendance_status_idx
  on public.event_registrations (attendance_status, completed_at);

comment on column public.event_registrations.attendance_status is
  'Event attendance state; set to completed only after an authenticated admin scans the ticket QR.';
comment on column public.event_registrations.completed_at is
  'Server timestamp when an authenticated admin completed the event ticket.';
comment on column public.event_registrations.completed_by is
  'Administrator auth user who completed the event ticket.';

commit;
