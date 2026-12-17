-- Durable reminder queue, yearly repeats, and dispatcher bookkeeping.
-- Apply this file once. Do not edit it after it has been applied.

do $$
declare
  rec record;
begin
  for rec in
    select conname
    from pg_constraint
    where conrelid = 'public.notifications'::regclass
      and contype = 'c'
      and (
        pg_get_constraintdef(oid) ilike '%recurrence_type%'
        or pg_get_constraintdef(oid) ilike '%recurrence_unit%'
      )
  loop
    execute format('alter table notifications drop constraint %I', rec.conname);
  end loop;
end $$;

alter table notifications
  add constraint notifications_recurrence_type_check
  check (recurrence_type in ('once', 'daily', 'weekly', 'monthly', 'yearly', 'custom'));

alter table notifications
  add constraint notifications_recurrence_unit_check
  check (
    recurrence_unit is null
    or recurrence_unit in ('minutes', 'hours', 'days', 'weeks', 'months', 'years')
  );

create table if not exists notification_queue (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid not null references notifications (id) on delete cascade,
  scheduled_for timestamptz not null,
  title text not null,
  body text not null default '',
  status text not null default 'pending'
    check (status in ('pending', 'sent', 'cancelled', 'failed')),
  workflow_run_id text,
  sent_at timestamptz,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (notification_id, scheduled_for)
);

create index if not exists notification_queue_due_idx
  on notification_queue (status, scheduled_for);

create table if not exists dispatcher_state (
  id text primary key,
  last_synced_at timestamptz,
  last_sync_reason text,
  last_dispatch_at timestamptz
);

insert into dispatcher_state (id)
values ('default')
on conflict (id) do nothing;

alter table notification_queue enable row level security;
alter table dispatcher_state enable row level security;

insert into schema_migrations (version)
values ('003_dispatch_queue_and_yearly')
on conflict (version) do nothing;
