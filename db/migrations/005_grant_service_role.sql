-- Let the server secret key read and write app tables.
-- New Supabase projects do not always grant these privileges automatically.
-- Do not grant anon or authenticated. This dashboard stays private.
-- Apply this file once. Do not edit it after it has been applied.

grant usage on schema public to service_role;

grant select, insert, update, delete on table
  public.otp_challenges,
  public.notifications,
  public.notification_deliveries,
  public.notification_queue,
  public.dispatcher_state,
  public.schema_migrations,
  public.schema_backups
to service_role;

grant usage, select on all sequences in schema public to service_role;

alter default privileges in schema public
  grant select, insert, update, delete on tables to service_role;

alter default privileges in schema public
  grant usage, select on sequences to service_role;

insert into schema_migrations (version)
values ('005_grant_service_role')
on conflict (version) do nothing;
