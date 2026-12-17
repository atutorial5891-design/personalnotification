import { start } from "workflow/api";
import { HookConflictError } from "workflow/errors";
import {
  sendNotificationDiscordMessage,
  formatWhen,
} from "@/lib/discord";
import { getSupabase } from "@/lib/supabase";
import { computeNextRun, describeRecurrence, shouldComplete } from "@/lib/recurrence";
import type { NotificationRecord, QueueRecord } from "@/lib/types";

const QUEUE_TOKEN_PREFIX = "reminder-queue:";
const CLAIM_STALE_MS = 2 * 60_000;
const MAX_SKIPPED_REPEATS = 10_000;

function sameInstant(left: string, right: string): boolean {
  return new Date(left).getTime() === new Date(right).getTime();
}

function asNotification(row: NotificationRecord): NotificationRecord {
  return {
    ...row,
    recurrence_days: row.recurrence_days ?? [],
    paused_until: row.paused_until ?? null,
  };
}

async function resumeExpiredPauses(): Promise<string[]> {
  const now = new Date().toISOString();
  const { data, error } = await getSupabase()
    .from("notifications")
    .update({
      status: "active",
      paused_until: null,
      updated_at: now,
    })
    .eq("status", "paused")
    .lte("paused_until", now)
    .select("id");
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => row.id as string);
}

export async function resumeExpiredPausesAndQueue(): Promise<void> {
  const resumedIds = await resumeExpiredPauses();
  for (const id of resumedIds) {
    await resyncNotification(id);
  }
}

function asQueue(row: QueueRecord): QueueRecord {
  return row;
}

export function queueWorkflowToken(queueId: string): string {
  return `${QUEUE_TOKEN_PREFIX}${queueId}`;
}

async function loadActiveNotifications(): Promise<NotificationRecord[]> {
  const { data, error } = await getSupabase()
    .from("notifications")
    .select("*")
    .eq("status", "active")
    .order("next_run_at", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => asNotification(row as NotificationRecord));
}

async function loadNotification(id: string): Promise<NotificationRecord | null> {
  const { data, error } = await getSupabase()
    .from("notifications")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? asNotification(data as NotificationRecord) : null;
}

async function loadQueueItem(id: string): Promise<QueueRecord | null> {
  const { data, error } = await getSupabase()
    .from("notification_queue")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? asQueue(data as QueueRecord) : null;
}

async function alreadyDelivered(notificationId: string, scheduledFor: string): Promise<boolean> {
  const { data, error } = await getSupabase()
    .from("notification_deliveries")
    .select("discord_ok")
    .eq("notification_id", notificationId)
    .eq("scheduled_for", scheduledFor)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return Boolean(data?.discord_ok);
}

async function cancelStaleQueueRows(
  notificationId: string,
  keepScheduledFor: string | null,
): Promise<void> {
  let query = getSupabase()
    .from("notification_queue")
    .update({
      status: "cancelled",
      updated_at: new Date().toISOString(),
    })
    .eq("notification_id", notificationId)
    .in("status", ["pending", "failed"]);

  if (keepScheduledFor) {
    query = query.neq("scheduled_for", keepScheduledFor);
  }

  const { error } = await query;
  if (error) throw new Error(error.message);
}

async function upsertPendingQueueItem(notification: NotificationRecord): Promise<QueueRecord> {
  const existing = await getSupabase()
    .from("notification_queue")
    .select("*")
    .eq("notification_id", notification.id)
    .eq("scheduled_for", notification.next_run_at)
    .maybeSingle();
  if (existing.error) throw new Error(existing.error.message);

  if (existing.data) {
    const row = asQueue(existing.data as QueueRecord);
    if (row.status === "sent" && (await alreadyDelivered(notification.id, notification.next_run_at))) {
      return row;
    }
    const { data, error } = await getSupabase()
      .from("notification_queue")
      .update({
        title: notification.title,
        body: notification.body,
        status: "pending",
        error: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", row.id)
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return asQueue(data as QueueRecord);
  }

  const inserted = await getSupabase()
    .from("notification_queue")
    .insert({
      notification_id: notification.id,
      scheduled_for: notification.next_run_at,
      title: notification.title,
      body: notification.body,
      status: "pending",
    })
    .select("*")
    .single();
  if (inserted.error) throw new Error(inserted.error.message);
  return asQueue(inserted.data as QueueRecord);
}

async function markQueue(
  id: string,
  patch: Partial<Pick<QueueRecord, "status" | "workflow_run_id" | "sent_at" | "error">>,
): Promise<void> {
  const { error } = await getSupabase()
    .from("notification_queue")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw new Error(error.message);
}

async function rememberSync(reason: string): Promise<void> {
  const { error } = await getSupabase()
    .from("dispatcher_state")
    .upsert({
      id: "default",
      last_synced_at: new Date().toISOString(),
      last_sync_reason: reason,
    });
  if (error) throw new Error(error.message);
}

async function rememberDispatch(): Promise<void> {
  const { error } = await getSupabase()
    .from("dispatcher_state")
    .upsert({
      id: "default",
      last_dispatch_at: new Date().toISOString(),
    });
  if (error) throw new Error(error.message);
}

export async function startQueueWorkflow(item: QueueRecord): Promise<string | null> {
  if (item.status !== "pending") return item.workflow_run_id;

  try {
    const { sendReminderWorkflow } = await import("@/workflows/send-reminder");
    const run = await start(sendReminderWorkflow, [item.id], {
      hook: {
        token: queueWorkflowToken(item.id),
      },
      deploymentId: "latest",
    });
    await markQueue(item.id, { workflow_run_id: run.runId, error: null });
    return run.runId;
  } catch (error) {
    if (HookConflictError.is(error)) {
      const runId = error.conflictingRunId ?? item.workflow_run_id;
      if (runId) await markQueue(item.id, { workflow_run_id: runId });
      return runId;
    }
    const message = error instanceof Error ? error.message : "Could not start reminder workflow.";
    console.error(message);
    await markQueue(item.id, { error: message });
    return null;
  }
}

export async function resetNotificationSchedule(notificationId: string): Promise<void> {
  const deliveries = await getSupabase()
    .from("notification_deliveries")
    .delete()
    .eq("notification_id", notificationId);
  if (deliveries.error) throw new Error(deliveries.error.message);

  const queue = await getSupabase()
    .from("notification_queue")
    .delete()
    .eq("notification_id", notificationId);
  if (queue.error) throw new Error(queue.error.message);
}

async function enqueueCurrentOccurrence(
  notification: NotificationRecord,
  depth = 0,
): Promise<QueueRecord | null> {
  if (depth > 50) {
    throw new Error("Could not advance the reminder schedule.");
  }
  if (notification.status !== "active") {
    await cancelStaleQueueRows(notification.id, null);
    return null;
  }

  if (await alreadyDelivered(notification.id, notification.next_run_at)) {
    await advanceDeliveredNotification(notification);
    const refreshed = await loadNotification(notification.id);
    if (!refreshed || refreshed.status !== "active") {
      await cancelStaleQueueRows(notification.id, null);
      return null;
    }
    return enqueueCurrentOccurrence(refreshed, depth + 1);
  }

  await cancelStaleQueueRows(notification.id, notification.next_run_at);
  const item = await upsertPendingQueueItem(notification);
  if (item.status === "pending") {
    await startQueueWorkflow(item);
  }
  return item;
}

export async function syncDispatchQueue(reason: string): Promise<{
  queued: number;
  cancelled: number;
}> {
  await resumeExpiredPauses();
  const active = await loadActiveNotifications();
  const activeIds = new Set(active.map((item) => item.id));
  let queued = 0;

  for (const notification of active) {
    const item = await enqueueCurrentOccurrence(notification);
    if (item?.status === "pending") queued += 1;
  }

  const openItems = await getSupabase()
    .from("notification_queue")
    .select("id, notification_id")
    .in("status", ["pending", "failed"]);
  if (openItems.error) throw new Error(openItems.error.message);

  let cancelled = 0;
  for (const row of openItems.data ?? []) {
    if (activeIds.has(row.notification_id as string)) continue;
    await markQueue(row.id as string, { status: "cancelled" });
    cancelled += 1;
  }

  await rememberSync(reason);
  return { queued, cancelled };
}

export async function resyncNotification(notificationId: string): Promise<void> {
  const notification = await loadNotification(notificationId);
  if (!notification || notification.status !== "active") {
    await cancelStaleQueueRows(notificationId, null);
    return;
  }
  await enqueueCurrentOccurrence(notification);
}

async function skipMissedRepeats(notification: NotificationRecord, occurrenceCount: number): Promise<{
  nextRun: Date | null;
  occurrenceCount: number;
  completed: boolean;
}> {
  let nextRun = computeNextRun(notification, notification.next_run_at);
  const now = Date.now();

  let skipped = 0;
  while (nextRun && nextRun.getTime() <= now) {
    if (shouldComplete(notification, nextRun, occurrenceCount)) {
      return { nextRun, occurrenceCount, completed: true };
    }
    skipped += 1;
    if (skipped > MAX_SKIPPED_REPEATS) {
      throw new Error("Could not skip missed reminder repeats.");
    }
    nextRun = computeNextRun(notification, nextRun.toISOString());
  }

  return {
    nextRun,
    occurrenceCount,
    completed: shouldComplete(notification, nextRun, occurrenceCount),
  };
}

async function advanceDeliveredNotification(notification: NotificationRecord): Promise<NotificationRecord | null> {
  const sentCount = notification.occurrence_count + 1;
  const advanced = await skipMissedRepeats(notification, sentCount);
  const completed = advanced.completed || !advanced.nextRun;

  const { data, error } = await getSupabase()
    .from("notifications")
    .update({
      occurrence_count: advanced.occurrenceCount,
      last_sent_at: new Date().toISOString(),
      next_run_at:
        completed || !advanced.nextRun ? notification.next_run_at : advanced.nextRun.toISOString(),
      status: completed ? "completed" : "active",
      updated_at: new Date().toISOString(),
    })
    .eq("id", notification.id)
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  return data ? asNotification(data as NotificationRecord) : null;
}

export async function loadReminderForWorkflow(queueId: string): Promise<{
  queueId: string;
  status: QueueRecord["status"] | "missing";
  scheduledFor: string | null;
}> {
  const item = await loadQueueItem(queueId);
  if (!item) {
    return { queueId, status: "missing", scheduledFor: null };
  }
  return {
    queueId: item.id,
    status: item.status,
    scheduledFor: item.scheduled_for,
  };
}

export async function deliverQueueItem(queueId: string): Promise<{
  sent: boolean;
  skipped: boolean;
  nextQueueId: string | null;
}> {
  let item = await loadQueueItem(queueId);
  if (!item || (item.status !== "pending" && item.status !== "failed")) {
    return { sent: false, skipped: true, nextQueueId: null };
  }

  let notification = await loadNotification(item.notification_id);
  if (
    notification?.status === "paused" &&
    notification.paused_until &&
    new Date(notification.paused_until).getTime() <= Date.now()
  ) {
    await resumeExpiredPausesAndQueue();
    notification = await loadNotification(item.notification_id);
    item = await loadQueueItem(queueId);
    if (!item || (item.status !== "pending" && item.status !== "failed")) {
      return { sent: false, skipped: true, nextQueueId: null };
    }
  }
  if (
    !notification ||
    notification.status !== "active" ||
    !sameInstant(notification.next_run_at, item.scheduled_for)
  ) {
    await markQueue(item.id, { status: "cancelled" });
    return { sent: false, skipped: true, nextQueueId: null };
  }

  if (item.status === "failed") {
    await markQueue(item.id, { status: "pending", error: null });
  }

  if (new Date(item.scheduled_for).getTime() > Date.now() + 5_000) {
    return { sent: false, skipped: true, nextQueueId: null };
  }

  const claimed = await getSupabase()
    .from("notification_deliveries")
    .insert({
      notification_id: notification.id,
      scheduled_for: notification.next_run_at,
      discord_ok: false,
    })
    .select("id")
    .maybeSingle();

  let deliveryId = claimed.data?.id as string | undefined;

  if (claimed.error) {
    if (claimed.error.code !== "23505") {
      throw new Error(claimed.error.message);
    }

    const existing = await getSupabase()
      .from("notification_deliveries")
      .select("id, discord_ok, error, sent_at")
      .eq("notification_id", notification.id)
      .eq("scheduled_for", notification.next_run_at)
      .maybeSingle();

    if (existing.error || !existing.data) {
      throw new Error(existing.error?.message || "Could not read the delivery record.");
    }
    if (existing.data.discord_ok) {
      await markQueue(item.id, { status: "sent", sent_at: new Date().toISOString(), error: null });
      const advanced = await advanceDeliveredNotification(notification);
      const nextItem =
        advanced && advanced.status === "active" ? await enqueueCurrentOccurrence(advanced) : null;
      return { sent: true, skipped: false, nextQueueId: nextItem?.id ?? null };
    }

    const claimedAt = existing.data.sent_at ? new Date(existing.data.sent_at).getTime() : 0;
    const inFlight = !existing.data.error && Date.now() - claimedAt < CLAIM_STALE_MS;
    if (inFlight) {
      return { sent: false, skipped: true, nextQueueId: null };
    }

    const restated = await getSupabase()
      .from("notification_deliveries")
      .update({ sent_at: new Date().toISOString(), error: null, discord_ok: false })
      .eq("id", existing.data.id)
      .eq("discord_ok", false)
      .eq("sent_at", existing.data.sent_at)
      .select("id")
      .maybeSingle();
    if (restated.error) throw new Error(restated.error.message);
    if (!restated.data) {
      return { sent: false, skipped: true, nextQueueId: null };
    }
    deliveryId = existing.data.id;
  }

  const latest = await loadNotification(notification.id);
  if (
    !latest ||
    latest.status !== "active" ||
    !sameInstant(latest.next_run_at, item.scheduled_for)
  ) {
    if (deliveryId) {
      await getSupabase()
        .from("notification_deliveries")
        .update({
          discord_ok: false,
          error: "Reminder was paused or changed before send.",
        })
        .eq("id", deliveryId)
        .eq("discord_ok", false);
    }
    await markQueue(item.id, { status: "cancelled" });
    return { sent: false, skipped: true, nextQueueId: null };
  }

  let discordSent = false;
  try {
    await sendNotificationDiscordMessage(
      [
        "**Reminder**",
        notification.title,
        notification.body,
        `When: ${formatWhen(notification.next_run_at)} IST`,
        `Repeat: ${describeRecurrence(notification)}`,
      ]
        .filter(Boolean)
        .join("\n"),
    );
    discordSent = true;

    await getSupabase()
      .from("notification_deliveries")
      .update({ discord_ok: true, error: null })
      .eq("id", deliveryId);

    await markQueue(item.id, {
      status: "sent",
      sent_at: new Date().toISOString(),
      error: null,
    });

    const advanced = await advanceDeliveredNotification(notification);
    const nextItem =
      advanced && advanced.status === "active" ? await enqueueCurrentOccurrence(advanced) : null;

    return { sent: true, skipped: false, nextQueueId: nextItem?.id ?? null };
  } catch (dispatchError) {
    const message = dispatchError instanceof Error ? dispatchError.message : "Dispatch failed";
    if (deliveryId) {
      await getSupabase()
        .from("notification_deliveries")
        .update({ discord_ok: discordSent, error: discordSent ? null : message })
        .eq("id", deliveryId);
    }
    await markQueue(item.id, { status: discordSent ? "sent" : "failed", error: message });
    throw dispatchError;
  }
}

export async function dispatchDueNotifications(): Promise<{
  sent: number;
  skipped: number;
  failed: number;
  queued: number;
}> {
  const sync = await syncDispatchQueue("dispatch");
  const now = new Date().toISOString();
  const { data, error } = await getSupabase()
    .from("notification_queue")
    .select("*")
    .in("status", ["pending", "failed"])
    .lte("scheduled_for", now)
    .order("scheduled_for", { ascending: true })
    .limit(50);
  if (error) throw new Error(error.message);

  let sent = 0;
  let skipped = 0;
  let failed = 0;

  for (const row of data ?? []) {
    try {
      const result = await deliverQueueItem((row as QueueRecord).id);
      if (result.sent) sent += 1;
      else skipped += 1;
    } catch (dispatchError) {
      failed += 1;
      console.error(dispatchError instanceof Error ? dispatchError.message : "Dispatch failed");
    }
  }

  const pending = await getSupabase()
    .from("notification_queue")
    .select("*")
    .eq("status", "pending")
    .gt("scheduled_for", now);
  if (pending.error) throw new Error(pending.error.message);

  for (const row of pending.data ?? []) {
    await startQueueWorkflow(asQueue(row as QueueRecord));
  }

  await rememberDispatch();
  return { sent, skipped, failed, queued: sync.queued };
}
