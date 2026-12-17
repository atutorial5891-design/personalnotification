-- Let a reminder be paused for a while, or stopped until it is resumed.
-- Apply this file once. Do not edit it after it has been applied.

alter table notifications
  add column if not exists paused_until timestamptz;

create index if not exists notifications_paused_until_idx
  on notifications (status, paused_until);

insert into schema_migrations (version)
values ('004_pause_notifications')
on conflict (version) do nothing;
