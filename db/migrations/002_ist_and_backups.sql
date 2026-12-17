-- Lock reminders to IST and add a backup table for safe schema changes.
-- Apply this file once. Do not edit it after it has been applied.

create table if not exists schema_backups (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  reason text not null,
  from_version text,
  to_version text,
  payload jsonb not null
);

create index if not exists schema_backups_created_idx
  on schema_backups (created_at desc);

alter table schema_backups enable row level security;

update notifications
set timezone = 'Asia/Kolkata'
where timezone is distinct from 'Asia/Kolkata';

alter table notifications
  alter column timezone set default 'Asia/Kolkata';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'notifications_timezone_ist'
  ) then
    alter table notifications
      add constraint notifications_timezone_ist
      check (timezone = 'Asia/Kolkata');
  end if;
end $$;

insert into schema_migrations (version)
values ('002_ist_and_backups')
on conflict (version) do nothing;
