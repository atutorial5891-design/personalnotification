import {
  getMissingSetupVars,
  isNotificationWebhookConfigured,
  isOtpWebhookConfigured,
} from "@/lib/env";
import { formatWhen } from "@/lib/format";
import { ensureSchema } from "@/lib/migrate";
import { getSupabase } from "@/lib/supabase";
import { APP_TIMEZONE_LABEL } from "@/lib/timezone";

const DAY_MS = 24 * 60 * 60_000;
const DISPATCH_STALE_MS = 50 * 60_000;
const SYNC_STALE_MS = 50 * 60_000;
const OVERDUE_MS = 40 * 60_000;
const MISSING_TIMER_MS = 20 * 60_000;
const DISCORD_LIMIT = 1900;

type CountResult = { count: number; error: string | null };

export type DailyStats = {
  collectedAt: string;
  durationMs: number;
  healthy: boolean;
  concerns: string[];
  server: {
    runtime: string;
    node: string;
    region: string;
    commit: string;
    memoryRssMb: number;
    memoryHeapMb: number;
  };
  setup: {
    missing: string[];
    otpWebhookConfigured: boolean;
    notificationWebhookConfigured: boolean;
    databaseReachable: boolean;
    schemaVersion: string | null;
    lastBackupAt: string | null;
    schemaError: string | null;
  };
  dispatcher: {
    lastSyncedAt: string | null;
    lastSyncReason: string | null;
    lastDispatchAt: string | null;
  };
  reminders: {
    active: number;
    paused: number;
    completed: number;
    overdue: number;
    expiredPauses: number;
    nextTitle: string | null;
    nextRunAt: string | null;
  };
  queue: {
    pending: number;
    failed: number;
    overdue: number;
    missingTimer: number;
    pendingWithError: number;
    recentErrors: string[];
  };
  deliveries: {
    sent24h: number;
    failed24h: number;
  };
  login: {
    otpRequests24h: number;
  };
};

function mb(bytes: number): number {
  return Math.round((bytes / (1024 * 1024)) * 10) / 10;
}

function ageMs(iso: string | null, now: number): number | null {
  if (!iso) return null;
  const value = new Date(iso).getTime();
  return Number.isFinite(value) ? now - value : null;
}

function when(iso: string | null): string {
  if (!iso) return "never";
  try {
    return `${formatWhen(iso)} ${APP_TIMEZONE_LABEL}`;
  } catch {
    return iso;
  }
}

function clip(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`;
}

async function countRows(
  run: () => PromiseLike<{ count: number | null; error: { message: string } | null }>,
): Promise<CountResult> {
  try {
    const { count, error } = await run();
    if (error) return { count: 0, error: error.message };
    if (count === null) return { count: 0, error: "Database count was missing." };
    return { count, error: null };
  } catch (error) {
    return {
      count: 0,
      error: error instanceof Error ? error.message : "Could not count rows.",
    };
  }
}

export async function collectDailyStats(): Promise<DailyStats> {
  const started = Date.now();
  const now = started;
  const since = new Date(now - DAY_MS).toISOString();
  const overdueBefore = new Date(now - OVERDUE_MS).toISOString();
  const missingTimerBefore = new Date(now - MISSING_TIMER_MS).toISOString();
  const concerns: string[] = [];
  const memory = process.memoryUsage();

  const stats: DailyStats = {
    collectedAt: new Date(now).toISOString(),
    durationMs: 0,
    healthy: true,
    concerns,
    server: {
      runtime: process.env.VERCEL_ENV || process.env.NODE_ENV || "unknown",
      node: process.version,
      region: process.env.VERCEL_REGION || "local",
      commit: (process.env.VERCEL_GIT_COMMIT_SHA || "").slice(0, 7) || "local",
      memoryRssMb: mb(memory.rss),
      memoryHeapMb: mb(memory.heapUsed),
    },
    setup: {
      missing: getMissingSetupVars(),
      otpWebhookConfigured: isOtpWebhookConfigured(),
      notificationWebhookConfigured: isNotificationWebhookConfigured(),
      databaseReachable: false,
      schemaVersion: null,
      lastBackupAt: null,
      schemaError: null,
    },
    dispatcher: {
      lastSyncedAt: null,
      lastSyncReason: null,
      lastDispatchAt: null,
    },
    reminders: {
      active: 0,
      paused: 0,
      completed: 0,
      overdue: 0,
      expiredPauses: 0,
      nextTitle: null,
      nextRunAt: null,
    },
    queue: {
      pending: 0,
      failed: 0,
      overdue: 0,
      missingTimer: 0,
      pendingWithError: 0,
      recentErrors: [],
    },
    deliveries: {
      sent24h: 0,
      failed24h: 0,
    },
    login: {
      otpRequests24h: 0,
    },
  };

  if (stats.setup.missing.length > 0) {
    concerns.push(`Missing setup: ${stats.setup.missing.join(", ")}`);
  }
  if (!stats.setup.otpWebhookConfigured) {
    concerns.push("OTP Discord webhook is not configured.");
  }
  if (!stats.setup.notificationWebhookConfigured) {
    concerns.push("Reminder Discord webhook is not configured.");
  }

  try {
    await ensureSchema();
  } catch (error) {
    stats.setup.schemaError =
      error instanceof Error ? error.message : "Could not check database tables.";
    concerns.push(stats.setup.schemaError);
  }

  const [
    active,
    paused,
    completed,
    overdueReminders,
    expiredPauses,
    pending,
    failed,
    overdueQueue,
    missingTimer,
    pendingWithError,
    sent24h,
    failed24h,
    otpRequests24h,
  ] = await Promise.all([
    countRows(() =>
      getSupabase()
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("status", "active"),
    ),
    countRows(() =>
      getSupabase()
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("status", "paused"),
    ),
    countRows(() =>
      getSupabase()
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("status", "completed"),
    ),
    countRows(() =>
      getSupabase()
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("status", "active")
        .lt("next_run_at", overdueBefore),
    ),
    countRows(() =>
      getSupabase()
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("status", "paused")
        .not("paused_until", "is", null)
        .lt("paused_until", overdueBefore),
    ),
    countRows(() =>
      getSupabase()
        .from("notification_queue")
        .select("id", { count: "exact", head: true })
        .eq("status", "pending"),
    ),
    countRows(() =>
      getSupabase()
        .from("notification_queue")
        .select("id", { count: "exact", head: true })
        .eq("status", "failed"),
    ),
    countRows(() =>
      getSupabase()
        .from("notification_queue")
        .select("id", { count: "exact", head: true })
        .in("status", ["pending", "failed"])
        .lt("scheduled_for", overdueBefore),
    ),
    countRows(() =>
      getSupabase()
        .from("notification_queue")
        .select("id", { count: "exact", head: true })
        .eq("status", "pending")
        .is("workflow_run_id", null)
        .lt("updated_at", missingTimerBefore),
    ),
    countRows(() =>
      getSupabase()
        .from("notification_queue")
        .select("id", { count: "exact", head: true })
        .eq("status", "pending")
        .not("error", "is", null),
    ),
    countRows(() =>
      getSupabase()
        .from("notification_deliveries")
        .select("id", { count: "exact", head: true })
        .eq("discord_ok", true)
        .gte("sent_at", since),
    ),
    countRows(() =>
      getSupabase()
        .from("notification_deliveries")
        .select("id", { count: "exact", head: true })
        .eq("discord_ok", false)
        .not("error", "is", null)
        .gte("sent_at", since),
    ),
    countRows(() =>
      getSupabase()
        .from("otp_challenges")
        .select("id", { count: "exact", head: true })
        .gte("created_at", since),
    ),
  ]);

  const countErrors = [
    active,
    paused,
    completed,
    overdueReminders,
    expiredPauses,
    pending,
    failed,
    overdueQueue,
    missingTimer,
    pendingWithError,
    sent24h,
    failed24h,
    otpRequests24h,
  ]
    .map((result) => result.error)
    .filter((message): message is string => Boolean(message));

  if (countErrors.length === 0) {
    stats.setup.databaseReachable = true;
  } else {
    concerns.push(`Database read failed: ${countErrors[0]}`);
  }

  stats.reminders.active = active.count;
  stats.reminders.paused = paused.count;
  stats.reminders.completed = completed.count;
  stats.reminders.overdue = overdueReminders.count;
  stats.reminders.expiredPauses = expiredPauses.count;
  stats.queue.pending = pending.count;
  stats.queue.failed = failed.count;
  stats.queue.overdue = overdueQueue.count;
  stats.queue.missingTimer = missingTimer.count;
  stats.queue.pendingWithError = pendingWithError.count;
  stats.deliveries.sent24h = sent24h.count;
  stats.deliveries.failed24h = failed24h.count;
  stats.login.otpRequests24h = otpRequests24h.count;

  if (stats.setup.databaseReachable) {
    try {
      const supabase = getSupabase();
      const [dispatcher, nextReminder, schema, backup, failedRows] = await Promise.all([
        supabase
          .from("dispatcher_state")
          .select("last_synced_at, last_sync_reason, last_dispatch_at")
          .eq("id", "default")
          .maybeSingle(),
        supabase
          .from("notifications")
          .select("title, next_run_at")
          .eq("status", "active")
          .order("next_run_at", { ascending: true })
          .limit(1)
          .maybeSingle(),
        supabase
          .from("schema_migrations")
          .select("version")
          .order("version", { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase
          .from("schema_backups")
          .select("created_at")
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase
          .from("notification_queue")
          .select("title, error, status")
          .in("status", ["pending", "failed"])
          .not("error", "is", null)
          .order("updated_at", { ascending: false })
          .limit(3),
      ]);

      if (dispatcher.error) throw new Error(dispatcher.error.message);
      stats.dispatcher.lastSyncedAt = dispatcher.data?.last_synced_at ?? null;
      stats.dispatcher.lastSyncReason = dispatcher.data?.last_sync_reason ?? null;
      stats.dispatcher.lastDispatchAt = dispatcher.data?.last_dispatch_at ?? null;

      if (nextReminder.error) {
        concerns.push(`Could not read the next reminder: ${nextReminder.error.message}`);
      } else if (nextReminder.data) {
        stats.reminders.nextTitle = clip(String(nextReminder.data.title ?? "Reminder"), 80);
        stats.reminders.nextRunAt = nextReminder.data.next_run_at as string;
      }

      if (schema.error) {
        concerns.push(`Could not read schema version: ${schema.error.message}`);
      } else {
        stats.setup.schemaVersion = (schema.data?.version as string | undefined) ?? null;
      }

      if (backup.error) {
        concerns.push(`Could not read backups: ${backup.error.message}`);
      } else {
        stats.setup.lastBackupAt = (backup.data?.created_at as string | undefined) ?? null;
      }

      if (failedRows.error) {
        concerns.push(`Could not read queue errors: ${failedRows.error.message}`);
      } else {
        stats.queue.recentErrors = (failedRows.data ?? [])
          .map((row) => {
            const title = clip(String(row.title ?? "Reminder"), 40);
            const status = String(row.status ?? "failed");
            const error = clip(String(row.error ?? "Send failed"), 80);
            return `${title} (${status}): ${error}`;
          })
          .filter(Boolean);
      }
    } catch (error) {
      concerns.push(error instanceof Error ? error.message : "Could not read dispatcher state.");
    }
  }

  const dispatchAge = ageMs(stats.dispatcher.lastDispatchAt, now);
  const syncAge = ageMs(stats.dispatcher.lastSyncedAt, now);
  if (stats.setup.databaseReachable && dispatchAge === null) {
    concerns.push("Catch-up dispatch has not run yet.");
  } else if (dispatchAge !== null && dispatchAge > DISPATCH_STALE_MS) {
    concerns.push(`Catch-up dispatch is stale. Last run ${when(stats.dispatcher.lastDispatchAt)}.`);
  }
  if (stats.setup.databaseReachable && syncAge === null) {
    concerns.push("Reminder sync has not run yet.");
  } else if (syncAge !== null && syncAge > SYNC_STALE_MS) {
    concerns.push(`Reminder sync is stale. Last run ${when(stats.dispatcher.lastSyncedAt)}.`);
  }
  if (stats.reminders.overdue > 0) {
    concerns.push(`${stats.reminders.overdue} active reminder(s) are overdue.`);
  }
  if (stats.reminders.expiredPauses > 0) {
    concerns.push(`${stats.reminders.expiredPauses} timed pause(s) did not resume.`);
  }
  if (stats.queue.failed > 0) {
    concerns.push(`${stats.queue.failed} queued send(s) failed.`);
  }
  if (stats.queue.pendingWithError > 0) {
    concerns.push(`${stats.queue.pendingWithError} pending reminder(s) could not start a Workflow.`);
  }
  if (stats.queue.overdue > 0) {
    concerns.push(`${stats.queue.overdue} queued send(s) are overdue.`);
  }
  if (stats.queue.missingTimer > 0) {
    concerns.push(`${stats.queue.missingTimer} pending reminder(s) have no Workflow timer.`);
  }
  if (stats.deliveries.failed24h > 0) {
    concerns.push(`${stats.deliveries.failed24h} Discord send(s) failed in the last 24 hours.`);
  }

  stats.healthy = concerns.length === 0;
  stats.durationMs = Date.now() - started;
  return stats;
}

export function formatDailyStatsMessage(stats: DailyStats): string {
  const nextReminder =
    stats.reminders.nextTitle && stats.reminders.nextRunAt
      ? `${stats.reminders.nextTitle} · ${when(stats.reminders.nextRunAt)}`
      : "none";

  const lines = [
    "**Daily stats**",
    `${when(stats.collectedAt)}`,
    `Status: ${stats.healthy ? "OK" : "Attention"}`,
    "",
    "**Concerns**",
    stats.concerns.length === 0 ? "None" : stats.concerns.map((item) => `- ${item}`).join("\n"),
    "",
    "**Server**",
    `Runtime: ${stats.server.runtime} · ${stats.server.region}`,
    `Commit: ${stats.server.commit} · Node ${stats.server.node}`,
    `Memory: ${stats.server.memoryRssMb} MB rss · ${stats.server.memoryHeapMb} MB heap`,
    `Collect time: ${stats.durationMs} ms`,
    "",
    "**Setup**",
    `Database: ${stats.setup.databaseReachable ? "reachable" : "not reachable"}`,
    `Webhooks: OTP ${stats.setup.otpWebhookConfigured ? "ok" : "missing"} · reminders ${
      stats.setup.notificationWebhookConfigured ? "ok" : "missing"
    }`,
    `Missing env: ${stats.setup.missing.length === 0 ? "none" : stats.setup.missing.join(", ")}`,
    `Schema: ${stats.setup.schemaVersion ?? "unknown"}`,
    `Last backup: ${when(stats.setup.lastBackupAt)}`,
    "",
    "**Dispatcher**",
    `Last sync: ${when(stats.dispatcher.lastSyncedAt)}${
      stats.dispatcher.lastSyncReason ? ` (${stats.dispatcher.lastSyncReason})` : ""
    }`,
    `Last dispatch: ${when(stats.dispatcher.lastDispatchAt)}`,
    "",
    "**Reminders**",
    `Active ${stats.reminders.active} · Paused ${stats.reminders.paused} · Completed ${stats.reminders.completed}`,
    `Overdue: ${stats.reminders.overdue} · Expired pauses: ${stats.reminders.expiredPauses}`,
    `Next: ${nextReminder}`,
    "",
    "**Queue and sends**",
    `Pending ${stats.queue.pending} · Failed ${stats.queue.failed} · Overdue ${stats.queue.overdue}`,
    `Missing timer: ${stats.queue.missingTimer} · Pending with error: ${stats.queue.pendingWithError}`,
    `Last 24h: sent ${stats.deliveries.sent24h} · failed ${stats.deliveries.failed24h}`,
    `OTP requests 24h: ${stats.login.otpRequests24h}`,
  ];

  if (stats.queue.recentErrors.length > 0) {
    lines.push("", "**Recent queue errors**", ...stats.queue.recentErrors);
  }

  const message = lines.join("\n");
  if (message.length <= DISCORD_LIMIT) return message;
  return `${message.slice(0, DISCORD_LIMIT - 1)}…`;
}
