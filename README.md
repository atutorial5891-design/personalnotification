# Personal Notification

Private mobile dashboard for one person. You sign in with a Discord OTP, then add, update, and delete reminders.

All reminder times are **IST** (`Asia/Kolkata`).

The app uses:

- **Vercel** for hosting and environment variables
- **Supabase** as the database
- **Two Discord webhooks**
  - `DISCORD_OTP_WEBHOOK_URL` for login OTP messages
  - `DISCORD_NOTIFICATION_WEBHOOK_URL` for reminder events

## Configuration names

Use these exact names in `.env.local` and in Vercel.

| Name | What to paste |
|---|---|
| `SUPABASE_URL` | Your Supabase project URL |
| `SUPABASE_PUBLISHABLE_KEY` | Public API key, for access governed by RLS |
| `SUPABASE_SECRET_KEY` | Private backend key, for privileged server-side operations |
| `SUPABASE_DB_URL` | Postgres connection string. Required so the app can create tables on first run |
| `DISCORD_OTP_WEBHOOK_URL` | Your first webhook URL |
| `DISCORD_NOTIFICATION_WEBHOOK_URL` | Your second webhook URL |
| `SESSION_SECRET` | Long random string for the login cookie |
| `CRON_SECRET` | Long random letters and numbers for the reminder dispatcher |

Never commit these values. Never put `SUPABASE_SECRET_KEY` or `SUPABASE_DB_URL` in a `NEXT_PUBLIC_` variable.

The server uses `SUPABASE_SECRET_KEY` for OTP storage, dashboard reads/writes, and reminder dispatch. `SUPABASE_PUBLISHABLE_KEY` is the public key. Row Level Security is enabled, so this public key cannot read OTP codes or notification rows.

`SUPABASE_DB_URL` is used only on the server to create tables, apply migrations, and write backups.

## Step 1. Create the two Discord webhooks

Create two webhooks. They can be in the same channel or in two channels.

1. Open Discord and go to the channel that should receive **login OTPs**
2. Open **Edit Channel** → **Integrations** → **Webhooks** → **New Webhook**
3. Name it something like `Personal Notification Login`
4. Click **Copy Webhook URL**
5. Save that value as `DISCORD_OTP_WEBHOOK_URL`
6. Repeat for the channel that should receive **reminders**
7. Save the second URL as `DISCORD_NOTIFICATION_WEBHOOK_URL`

What each webhook receives:

| Webhook | Messages |
|---|---|
| `DISCORD_OTP_WEBHOOK_URL` | Login OTP, dashboard unlocked |
| `DISCORD_NOTIFICATION_WEBHOOK_URL` | Notification created, updated, deleted, and due reminders |

A valid webhook URL looks like:

```text
https://discord.com/api/webhooks/WEBHOOK_ID/WEBHOOK_TOKEN
```

The app also accepts `discordapp.com`, Canary/PTB hosts, and versioned paths such as `/api/v10/webhooks/`.

## Step 2. Create the Supabase project

1. Go to [https://supabase.com/dashboard](https://supabase.com/dashboard)
2. Create a project and wait until it is ready
3. Open **Project Settings → API**
4. Copy these three values:
   - **Project URL** → `SUPABASE_URL`
   - **Publishable key** → `SUPABASE_PUBLISHABLE_KEY`
   - **Secret key** → `SUPABASE_SECRET_KEY`

If your project still shows the older key names:

- `anon` `public` can be used as `SUPABASE_PUBLISHABLE_KEY`
- `service_role` `secret` can be used as `SUPABASE_SECRET_KEY`

Then copy the database connection string:

1. Open **Project Settings → Database**
2. Copy the **URI** connection string
3. Save it as `SUPABASE_DB_URL`

For Vercel, prefer the **pooler / session** URI if the dashboard shows one. Direct database hosts can fail from serverless functions.

## Step 3. First-run tables

You do **not** need to create tables by hand.

When `SUPABASE_DB_URL` is set, the app creates missing tables the first time you open login, request an OTP, or dispatch reminders. It applies every file in `db/migrations/` that is not yet recorded in `schema_migrations`.

Current files:

1. `001_init.sql` — notifications, OTP challenges, deliveries
2. `002_ist_and_backups.sql` — IST lock and the `schema_backups` table
3. `003_dispatch_queue_and_yearly.sql` — reminder queue, yearly repeats, dispatcher state
4. `004_pause_notifications.sql` — pause a reminder for a while, or stop it until resume

If you want to create tables before the first page load:

```bash
npm run db:migrate
```

Manual fallback: paste `001_init.sql`, then `002_ist_and_backups.sql`, then `003_dispatch_queue_and_yearly.sql`, then `004_pause_notifications.sql`, into the Supabase SQL editor, in that order.

## Step 4. Run locally

```bash
npm install
cp .env.example .env.local
```

Edit `.env.local` and fill in every value from Steps 1 and 2. Then add:

```bash
SESSION_SECRET=replace-with-a-long-random-secret
CRON_SECRET=replaceWithALongRandomCronSecret
```

Start the app:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). If anything is missing, the login page lists it. If tables were missing, the app creates them on this first visit.

## Step 5. Sign in

1. Tap **Send OTP to Discord**
2. Open the Discord channel for `DISCORD_OTP_WEBHOOK_URL`
3. Copy the 6-digit code
4. Enter the OTP in the dashboard
5. After login, the app opens **Add notification**

The session stays on that phone for 7 days.

## Step 6. Deploy on Vercel

1. Push this repo to GitHub
2. Open [https://vercel.com/new](https://vercel.com/new)
3. Import the GitHub repository
4. Before the first deploy, open **Environment Variables** and add:

```text
SUPABASE_URL
SUPABASE_PUBLISHABLE_KEY
SUPABASE_SECRET_KEY
SUPABASE_DB_URL
DISCORD_OTP_WEBHOOK_URL
DISCORD_NOTIFICATION_WEBHOOK_URL
SESSION_SECRET
CRON_SECRET
```

5. Apply them to Production, Preview, and Development
6. Deploy

After that, every GitHub push to the connected branch deploys automatically.

The first production visit creates any missing tables, as long as `SUPABASE_DB_URL` is present.

If you add or change a Vercel variable later, redeploy so the new value is used.

## Step 7. Turn on reminder delivery

Reminder delivery runs inside the Vercel app. You do **not** need a GitHub Action.

After deploy, Vercel creates two schedules from `vercel.json`:

1. **Every day at 00:00 IST**, `/api/cron/sync` reads every active reminder from Supabase and rebuilds the send list in `notification_queue`.
2. **Every 15 minutes**, `/api/cron/dispatch` sends anything that is due and starts a timer for anything still waiting.

Each queued reminder also starts a Vercel Workflow. That workflow sleeps until the reminder's IST time, then sends it to `DISCORD_NOTIFICATION_WEBHOOK_URL`. The send is recorded in `notification_deliveries` and `notification_queue`, so the same occurrence is not sent twice.

When you add, edit, or delete a reminder, the app resyncs that reminder immediately and starts a new timer if needed. You do not have to wait for midnight.

Repeating reminders stay on the list after a send:

- hourly, daily, weekly, monthly, yearly, or a custom interval
- optional end date
- optional stop-after count

A repeating reminder is queued again for its next IST time as soon as the current one is sent.

Both schedule routes require `CRON_SECRET`. Vercel sends that secret automatically when `CRON_SECRET` is set on the project.

To test a sync after deploy:

```bash
curl -H "Authorization: Bearer YOUR_CRON_SECRET" \
  https://your-app.vercel.app/api/cron/sync
```

## Using the dashboard

- Every date and time is IST
- Default reminder type is **one time**
- Repeat options: daily, weekly, monthly, yearly, or a custom interval
- Weekly reminders need at least one weekday
- Repeat duration can stop on an end date or after a chosen number of sends
- Create, update, delete, and due reminders all go to `DISCORD_NOTIFICATION_WEBHOOK_URL`
- The list shows whether a reminder has already been sent
- From **List**, pause a reminder for 1 hour, until tomorrow, 1 day, or 1 week
- **Stop** keeps it paused until you tap **Resume**
- A timed pause turns itself back on after that time, including when you open **List** or the next send check runs

## Backup table

Live reminder data is copied into `schema_backups` **before** any pending migration runs, if those tables already contain rows.

Each backup row stores:

- `reason` such as `before:003_add_notes`
- `from_version` and `to_version`
- `payload` JSON with `otp_challenges`, `notifications`, `notification_deliveries`, `notification_queue`, and `dispatcher_state`

You can inspect backups in the Supabase table editor: open `schema_backups` and look at the newest `created_at`.

This is a safety copy inside the same database. It does not replace a Supabase project backup.

## How to change a table later

Use this order every time. It keeps the old data available while the app moves to the new shape.

1. **Add a new numbered SQL file.** Do not edit a file that has already been applied.
   Example: `db/migrations/003_add_notes.sql`
2. **Prefer additive changes first.** Add a column or a new table. Leave the old table in place.
3. **If you must replace a table**, use expand, copy, then switch:
   - Create `notifications_v2` with the new columns
   - Copy rows from `notifications` into `notifications_v2`
   - Rename `notifications` to `notifications_legacy`
   - Rename `notifications_v2` to `notifications`
   - Keep `notifications_legacy` until you have checked the dashboard
4. **Deploy or run** `npm run db:migrate`. The runner writes a `schema_backups` snapshot, then applies the new file.
5. **Check the dashboard.** Create, edit, and list one reminder.
6. **Drop the legacy table only after that check**, in a later migration such as `004_drop_notifications_legacy.sql`.

Example additive migration:

```sql
alter table notifications
  add column if not exists notes text not null default '';
```

Do not put `DROP TABLE notifications` in the same file that first introduces the replacement table.

## Restore from a backup

Restore replaces the current rows in the live tables with the chosen snapshot.

1. Find the backup id:

```sql
select id, created_at, reason, from_version, to_version
from schema_backups
order by created_at desc;
```

2. Restore the latest backup:

```bash
CONFIRM_RESTORE=yes npm run db:restore
```

3. Or restore one specific backup:

```bash
CONFIRM_RESTORE=yes BACKUP_ID=paste-the-uuid-here npm run db:restore
```

Restore copies only columns that still exist on the current tables. If a migration renamed or removed a column, recreate that column or copy the value in SQL before restoring.

After restore, open the dashboard and confirm the reminders look right.

## Database rules

1. Never edit a migration after it has been applied
2. Always add the next numbered file
3. Keep SQL safe to re-run where possible (`if not exists`)
4. Apply files in numeric order
5. Let the app or `npm run db:migrate` record the version in `schema_migrations`

See `db/README.md` for the same database steps in a shorter form.
