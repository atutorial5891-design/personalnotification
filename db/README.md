# Database migrations

All Supabase / Postgres scripts live in this folder.

## Layout

| Path | Purpose |
|---|---|
| `migrations/` | Numbered SQL files applied **once**, in order |
| `README.md` | How to apply, back up, and change tables |

Current version: `005_grant_service_role.sql`

## First-run create

The app creates missing tables on first use when `SUPABASE_DB_URL` is set.

You can also apply pending files yourself:

```bash
npm run db:migrate
```

Manual SQL editor order:

1. `migrations/001_init.sql`
2. `migrations/002_ist_and_backups.sql`
3. `migrations/003_dispatch_queue_and_yearly.sql`
4. `migrations/004_pause_notifications.sql`
5. `migrations/005_grant_service_role.sql`

If login says `permission denied for table otp_challenges`, run this in the Supabase SQL editor, then reload:

```sql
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
```

## Backup table

`schema_backups` stores a JSON snapshot of:

- `otp_challenges`
- `notifications`
- `notification_deliveries`
- `notification_queue`
- `dispatcher_state`

The migrate runner writes a snapshot **before** each pending migration, if those tables already have rows.

Inspect backups:

```sql
select id, created_at, reason, from_version, to_version
from schema_backups
order by created_at desc;
```

## Safe table change

1. Add the next numbered file. Never edit an applied file.
2. Add new columns or a new table first.
3. If a table must be replaced, create the new table, copy the rows, rename the old table to `*_legacy`, then rename the new table into place.
4. Run `npm run db:migrate` or deploy the app so the new file is applied. A backup is written first.
5. Check the dashboard.
6. Drop `*_legacy` only in a later migration.

## Restore

```bash
CONFIRM_RESTORE=yes npm run db:restore
CONFIRM_RESTORE=yes BACKUP_ID=uuid npm run db:restore
```

Restore replaces current live rows with the backup payload. It copies only columns that still exist.

## Rules

1. Never edit a migration that has already been applied
2. Always add a new file for a table or column change
3. Keep each file idempotent where possible
4. Apply files in numeric order
5. Record each applied version in `schema_migrations`
