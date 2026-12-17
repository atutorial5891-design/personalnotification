# Personal Notification

Private mobile dashboard for one person. You sign in with a Discord OTP, then add, update, pause, resume, and delete reminders.

All reminder times are **IST** (`Asia/Kolkata`).

The app uses:

- **Vercel** for hosting, environment variables, and schedules
- **Vercel Workflow** to sleep until each reminder's IST time and then send it
- **Supabase** as the database
- **Two Discord webhooks**
  - `DISCORD_OTP_WEBHOOK_URL` for login OTP messages
  - `DISCORD_NOTIFICATION_WEBHOOK_URL` for reminder events

Reminder delivery runs inside this Vercel app.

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

`CRON_SECRET` must be letters and numbers only. Vercel sends it as an `Authorization` header.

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

A due reminder message looks like:

```text
**Reminder**
Pay electricity bill
Any extra note
When: 17 Dec 2026, 6:00 pm IST
Repeat: One time
```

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

If the database password contains `#`, `/`, `?`, `@`, or other symbols, those characters must be URL-encoded in `SUPABASE_DB_URL`. For example, `#` becomes `%23`. The app also encodes a pasted URI when the password would otherwise make the URL invalid.

## Step 3. First-run tables

The app creates the tables for you.

When `SUPABASE_DB_URL` is set, the app creates missing tables the first time you open login, request an OTP, or dispatch reminders. It applies every file in `db/migrations/` that is not yet recorded in `schema_migrations`.

Current files:

1. `001_init.sql` — notifications, OTP challenges, deliveries
2. `002_ist_and_backups.sql` — IST lock and the `schema_backups` table
3. `003_dispatch_queue_and_yearly.sql` — reminder queue, yearly repeats, dispatcher state
4. `004_pause_notifications.sql` — pause a reminder for a while, or stop it until resume
5. `005_grant_service_role.sql` — allow the server secret key to use the app tables

Reminder data lives in these tables:

| Table | What it stores |
|---|---|
| `notifications` | Title, IST time, repeat rules, status, pause time, last send |
| `notification_queue` | The current send list. One row per reminder occurrence |
| `notification_deliveries` | Whether that occurrence already reached Discord |
| `dispatcher_state` | Last sync time, last sync reason, last dispatch time |
| `otp_challenges` | Hashed login codes |
| `schema_migrations` | Which SQL files have been applied |
| `schema_backups` | Safety copies taken before a migration |

Queue `status` values:

| Status | Meaning |
|---|---|
| `pending` | Waiting to send, or waiting for a Workflow timer |
| `sent` | Discord accepted the reminder |
| `failed` | The last send failed and will be retried |
| `cancelled` | The reminder was paused, stopped, deleted, edited, or is no longer due |

Notification `status` values:

| Status | Meaning |
|---|---|
| `active` | Will send at `next_run_at` |
| `paused` | Held. A timed pause stores `paused_until`. **Stop** leaves `paused_until` empty |
| `completed` | One-time send finished, or a repeat hit its end date or stop-after count |

If you want to create tables before the first page load:

```bash
npm run db:migrate
```

Manual fallback: paste `001_init.sql`, then `002_ist_and_backups.sql`, then `003_dispatch_queue_and_yearly.sql`, then `004_pause_notifications.sql`, then `005_grant_service_role.sql`, into the Supabase SQL editor, in that order.

If login says `permission denied for table otp_challenges`, the tables exist but the secret key cannot use them yet. Open the Supabase SQL editor and run:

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

Then reload the login page. Do not grant these tables to `anon` or `authenticated`.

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

Vercel schedules run only after deploy. Locally you can still queue and send by calling the cron routes with `CRON_SECRET`:

```bash
curl -H "Authorization: Bearer YOUR_CRON_SECRET" \
  http://localhost:3000/api/cron/sync

curl -H "Authorization: Bearer YOUR_CRON_SECRET" \
  http://localhost:3000/api/cron/dispatch

curl -H "Authorization: Bearer YOUR_CRON_SECRET" \
  http://localhost:3000/api/cron/stats
```

## Step 5. Sign in

1. Tap **Send OTP to Discord**
2. Open the Discord channel for `DISCORD_OTP_WEBHOOK_URL`
3. Copy the 6-digit code
4. Enter the OTP in the dashboard
5. After login, the app opens **Add notification**

The session stays on that phone for 7 days. **Logout** in the bottom bar ends it.

OTP rules:

- The code expires in 5 minutes
- A new OTP can be requested after 30 seconds
- Five wrong tries locks that code. Request a new OTP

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

The first production visit creates any missing tables, as long as `SUPABASE_DB_URL` is present. That includes `notification_queue`, `dispatcher_state`, and `paused_until` on an existing database.

If you add or change a Vercel variable later, redeploy so the new value is used.

## Step 7. Turn on reminder delivery

Reminder delivery runs inside the Vercel app.

After deploy, Vercel creates three schedules from `vercel.json`:

1. **Every day at 00:00 IST**, `/api/cron/sync` reads every active reminder from Supabase and rebuilds the send list in `notification_queue`. It then sends anything already due.
2. **Every 15 minutes**, `/api/cron/dispatch` sends anything that is due, retries failed sends, and starts a timer for anything still waiting.
3. **Every day at 03:00 IST**, `/api/cron/stats` collects a cheap health snapshot and posts it to `DISCORD_NOTIFICATION_WEBHOOK_URL`.

On the Hobby plan, a schedule can run up to 15 minutes after its clock time. The Workflow timer is what aims for the exact IST minute. The 15-minute job is the safety net if a timer did not start or a send failed.

Each queued reminder also starts a Vercel Workflow:

1. The app writes or refreshes one `notification_queue` row for the reminder's current `next_run_at`
2. It starts `sendReminderWorkflow` for that queue id
3. The workflow claims a unique token so a second copy of the same timer is skipped
4. It sleeps until the reminder's IST time
5. It sends the reminder to `DISCORD_NOTIFICATION_WEBHOOK_URL`
6. It records the send in `notification_deliveries` and marks the queue row `sent`
7. If the reminder repeats, it queues the next IST time and starts the next workflow

The send is claimed before Discord is called. The same occurrence is not sent twice, even if the Workflow and the 15-minute catch-up both run.

When you add, edit, pause, resume, or delete a reminder, the app resyncs that reminder immediately. You do not have to wait for midnight.

Edit behavior:

- Saving an edit resets `occurrence_count` and `last_sent_at`
- Old delivery rows and queue rows for that reminder are deleted
- The edited reminder is queued again from the new date and time
- Saving an edit also sets the reminder back to `active`

Delete behavior:

- The notification row is removed
- Queue rows and delivery rows for that reminder are removed with it
- A sleeping Workflow wakes later, sees the queue row is gone, and skips the send

Repeating reminders stay on the list after a send:

- daily, weekly, monthly, yearly, or a custom interval
- custom units: minutes, hours, days, weeks, months, years
- hourly reminders use **Custom** with unit **Hours**
- optional end date
- optional stop-after count

A repeating reminder is queued again for its next IST time as soon as the current one is sent.

If the app was down across several repeat times, the due occurrence is sent once. Later missed repeats are skipped until the next future IST time. Those skipped repeats do not count toward **Stop after this many times**. Only successful sends increase `occurrence_count`.

All three schedule routes require `CRON_SECRET`. Vercel sends that secret automatically when `CRON_SECRET` is set on the project.

To test a sync after deploy:

```bash
curl -H "Authorization: Bearer YOUR_CRON_SECRET" \
  https://your-app.vercel.app/api/cron/sync
```

To test a catch-up send after deploy:

```bash
curl -H "Authorization: Bearer YOUR_CRON_SECRET" \
  https://your-app.vercel.app/api/cron/dispatch
```

To send the daily stats report now:

```bash
curl -H "Authorization: Bearer YOUR_CRON_SECRET" \
  https://your-app.vercel.app/api/cron/stats
```

A successful sync response looks like:

```json
{
  "ok": true,
  "queued": 2,
  "cancelled": 0,
  "dispatch": {
    "sent": 0,
    "skipped": 0,
    "failed": 0,
    "queued": 2
  }
}
```

A successful dispatch response looks like:

```json
{
  "ok": true,
  "sent": 1,
  "skipped": 0,
  "failed": 0,
  "queued": 2
}
```

A successful stats response looks like:

```json
{
  "ok": true,
  "stats": {
    "healthy": true,
    "concerns": []
  }
}
```

You can also inspect `dispatcher_state` in Supabase. `last_synced_at` and `last_dispatch_at` update after those jobs run.

The 3:00 am IST report checks setup, database reachability, dispatcher freshness, reminder counts, expired pauses, overdue or failed queue rows, Workflow timers, Discord sends in the last 24 hours, OTP request count, process memory, and the current Vercel region and commit. It may create missing tables the same way the other jobs do. It does not query Vercel usage APIs, dump tables, or send extra webhook tests. On Hobby, the schedule can start up to 15 minutes after 3:00 am. Concerns are listed first so they stay visible if Discord shortens the message.

A daily stats message looks like:

```text
**Daily stats**
17 Dec 2026, 3:00 am IST
Status: OK

**Concerns**
None

**Server**
Runtime: production · bom1
Commit: 851ae30 · Node v24.0.0
Memory: 128 MB rss · 64 MB heap
Collect time: 420 ms
```

## Reminder workflow

This is the full path from a saved reminder to a Discord message.

```text
Add / edit / resume
        |
        v
Save in notifications
        |
        v
Queue current next_run_at in notification_queue
        |
        v
Start Vercel Workflow
        |
        +--> sleep until IST time
        |
        v
Re-check the reminder is still active
        |
        v
Claim notification_deliveries
        |
        v
Send to DISCORD_NOTIFICATION_WEBHOOK_URL
        |
        +--> success: mark sent, advance or complete
        |
        +--> failure: mark failed, retry on the next catch-up
```

Midnight sync and the 15-minute catch-up both rebuild this queue from active reminders, then start any missing Workflow timers.

Pause and stop cancel the waiting or failed queue rows. A sleeping Workflow can still wake later, see that the reminder is paused, and skip the send.

## Using the dashboard

- Every date and time is IST
- Default reminder type is **one time**
- Repeat options: daily, weekly, monthly, yearly, or a custom interval
- Weekly reminders need at least one weekday
- Repeat duration can stop on an end date or after a chosen number of sends
- Create, update, delete, and due reminders all go to `DISCORD_NOTIFICATION_WEBHOOK_URL`
- **List** shows the next IST time, repeat rule, status, and whether it has already been sent
- From **List**, pause a reminder for 1 hour, until tomorrow, 1 day, or 1 week
- **Until tomorrow** means the next midnight IST
- **Stop** keeps it paused until you tap **Resume**
- A timed pause turns itself back on after that time, including when you open **List**, open the reminder, or the next send check runs
- Completed reminders cannot be paused or resumed
- Saving an edit starts that reminder again from the new date and time

## Success and error handling

The dashboard keeps a successful save even if a follow-up step fails. The form then shows the warning so you can fix it.

### Dashboard success

| Action | Success result |
|---|---|
| Add reminder | Saved, queued, Workflow started, Discord **Notification created** sent, then **List** opens |
| Edit reminder | Saved, old queue cleared, new time queued, Discord **Notification updated** sent, then **List** opens |
| Delete reminder | Removed, Discord **Notification deleted** sent, then **List** opens |
| Pause or stop | Status becomes `paused`, waiting queue rows are cancelled, **List** refreshes |
| Resume | Status becomes `active`, the current occurrence is queued again, **List** refreshes |
| Due send | Discord **Reminder** sent, delivery marked successful, list shows **last sent** |

### Dashboard warnings

These still save the reminder. The form stays on the page and shows the warning.

| Message | Meaning | What to do |
|---|---|---|
| `Saved, but the reminder was not queued yet: ...` | The row is in Supabase, but `notification_queue` was not updated | Check Vercel logs. The next midnight sync or 15-minute catch-up will queue it again |
| `Saved, but Discord did not receive the event: ...` | The reminder is saved. The created/updated Discord notice failed | Check `DISCORD_NOTIFICATION_WEBHOOK_URL`. The due reminder can still send later |
| `Deleted, but Discord did not receive the event: ...` | The reminder is already deleted. Only the Discord notice failed | Check the notification webhook |

Pause, stop, and resume still succeed if the queue refresh fails. A paused reminder is skipped at send time even if an old queue row is still waiting. Resume is queued again by the next catch-up if the immediate refresh failed.

### Dashboard errors

The form or list shows the error and does not continue.

| Message | Meaning |
|---|---|
| `Add a title for this notification.` | Title is empty |
| `Choose the date and time.` | Date or time is missing |
| `The date and time could not be read.` | The IST date or time is invalid |
| `That local time does not exist in IST.` | The chosen clock time cannot be resolved |
| `Choose at least one weekday for a weekly reminder.` | Weekly repeat has no day selected |
| `Sign in with the Discord OTP first.` | Session missing or expired |
| `Notification not found.` | The reminder id is gone |
| `This reminder is already finished.` | Pause or resume was used on a completed reminder |
| `Choose how long to pause this reminder.` | Pause request had no valid duration |
| `Could not load notifications.` | List request failed |
| `Could not save notification.` | Create or update failed |
| `Could not pause notification.` | Pause request failed |
| `Could not resume notification.` | Resume request failed |
| `Could not delete notification.` | Delete request failed |

### Login success and errors

| Result | Meaning |
|---|---|
| OTP sent | Discord login channel received the 6-digit code |
| Dashboard unlocked | OTP matched. Session cookie is set |
| Missing setup values | Login page lists every missing environment name |
| Invalid webhook URL | Login page says which Discord webhook is not valid |
| `Wait a few seconds before requesting another OTP.` | Wait 30 seconds and try again |
| `Enter the 6-digit OTP.` | The code is incomplete |
| `Request a new OTP first.` | No unused OTP is stored |
| `That OTP has expired. Request a new one.` | The 5-minute window passed |
| `That OTP is not correct.` | The code does not match |
| `Too many attempts. Request a new OTP.` | Five wrong tries |
| `Database tables are missing...` | Add `SUPABASE_DB_URL` and reload |
| `permission denied for table otp_challenges` | Run the grant SQL in Step 3, then reload |
| `SUPABASE_DB_URL is not a valid Postgres URI...` | Copy the Postgres URI again. URL-encode password symbols such as `#`, `/`, `?`, and `@` |
| `Could not reach the Supabase database...` | Use the pooler URI for `SUPABASE_DB_URL` on Vercel |
| `Supabase rejected the API key...` | Check `SUPABASE_SECRET_KEY` |
| `Supabase rejected SUPABASE_PUBLISHABLE_KEY.` | Check `SUPABASE_PUBLISHABLE_KEY`. A valid public key can still be blocked from reading private tables |

### Send, queue, and schedule errors

| What happened | What the app does |
|---|---|
| Cron call without the right `CRON_SECRET` | Returns `401` and `{ "error": "Unauthorized" }` |
| `CRON_SECRET` is missing on the server | Cron routes also return `401` |
| Sync, dispatch, or stats throws | Returns `500` with the error message. Check Vercel function logs |
| Daily stats collected, but Discord did not receive the report | Returns `500`. Check `DISCORD_NOTIFICATION_WEBHOOK_URL` |
| Workflow cannot start | Queue row stays `pending` and stores the error. Catch-up starts the timer later |
| Another Workflow already owns that queue id | The extra run is skipped. The first timer keeps going |
| Reminder is paused, stopped, deleted, or edited before send | Queue row is cancelled. Discord is not called |
| Timed pause expired just as the send started | The reminder is turned back on, then sent if it is still due |
| Discord webhook fails | Queue row becomes `failed`. Delivery stays unsuccessful. The next catch-up retries it |
| Discord succeeded, then a later database write failed | The delivery is kept as successful so the same occurrence is not sent again |
| Two senders try the same occurrence | The second sender sees the claim and skips. If the first claim is stale for 2 minutes with no success, the send is retried |
| Reminder is more than a few seconds early | The send is skipped and left for the Workflow or the next catch-up |

Failed queue rows are retried by `/api/cron/dispatch`. Inspect `notification_queue.error` and `notification_deliveries.error` in Supabase if a reminder did not arrive.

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
   Example: `db/migrations/005_add_notes.sql`
2. **Prefer additive changes first.** Add a column or a new table. Leave the old table in place.
3. **If you must replace a table**, use expand, copy, then switch:
   - Create `notifications_v2` with the new columns
   - Copy rows from `notifications` into `notifications_v2`
   - Rename `notifications` to `notifications_legacy`
   - Rename `notifications_v2` to `notifications`
   - Keep `notifications_legacy` until you have checked the dashboard
4. **Deploy or run** `npm run db:migrate`. The runner writes a `schema_backups` snapshot, then applies the new file.
5. **Check the dashboard.** Create, edit, and list one reminder.
6. **Drop the legacy table only after that check**, in a later migration such as `006_drop_notifications_legacy.sql`.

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

After restore, open the dashboard and confirm the reminders look right. Then call `/api/cron/sync` with `CRON_SECRET` so `notification_queue` matches the restored reminders.

## Database rules

1. Never edit a migration after it has been applied
2. Always add the next numbered file
3. Keep SQL safe to re-run where possible (`if not exists`)
4. Apply files in numeric order
5. Let the app or `npm run db:migrate` record the version in `schema_migrations`

See `db/README.md` for the same database steps in a shorter form.
