-- Initial schema for Personal Notification.
-- Apply this file once. Do not edit it after it has been applied.
-- Future table changes belong in the next numbered file, for example 002_....sql.

create extension if not exists pgcrypto;

create table if not exists schema_migrations (
  version text primary key,
  applied_at timestamptz not null default now()
);

create table if not exists otp_challenges (
  id uuid primary key default gen_random_uuid(),
  code_hash text not null,
  expires_at timestamptz not null,
  attempts integer not null default 0,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists notifications (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null default '',
  timezone text not null default 'Asia/Kolkata',
  scheduled_at timestamptz not null,
  next_run_at timestamptz not null,
  recurrence_type text not null default 'once'
    check (recurrence_type in ('once', 'daily', 'weekly', 'monthly', 'custom')),
  recurrence_interval integer not null default 1
    check (recurrence_interval >= 1),
  recurrence_unit text
    check (recurrence_unit is null or recurrence_unit in ('minutes', 'hours', 'days', 'weeks', 'months')),
  recurrence_days integer[],
  recurrence_end_at timestamptz,
  recurrence_count integer
    check (recurrence_count is null or recurrence_count >= 1),
  occurrence_count integer not null default 0,
  status text not null default 'active'
    check (status in ('active', 'paused', 'completed')),
  last_sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists notification_deliveries (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid not null references notifications (id) on delete cascade,
  scheduled_for timestamptz not null,
  sent_at timestamptz not null default now(),
  discord_ok boolean not null default false,
  error text,
  unique (notification_id, scheduled_for)
);

create index if not exists notifications_due_idx
  on notifications (status, next_run_at);

create index if not exists otp_challenges_created_idx
  on otp_challenges (created_at desc);

alter table otp_challenges enable row level security;
alter table notifications enable row level security;
alter table notification_deliveries enable row level security;
alter table schema_migrations enable row level security;

insert into schema_migrations (version)
values ('001_init')
on conflict (version) do nothing;
