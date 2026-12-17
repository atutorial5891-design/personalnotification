import { getSupabase } from "@/lib/supabase";
import { trySendNotificationDiscordMessage, formatWhen } from "@/lib/discord";
import {
  resetNotificationSchedule,
  resumeExpiredPausesAndQueue,
  resyncNotification,
} from "@/lib/dispatch";
import { describeRecurrence } from "@/lib/recurrence";
import { nextZonedMidnight, zonedLocalToUtc } from "@/lib/time";
import { APP_TIMEZONE } from "@/lib/timezone";
import type { NotificationInput, NotificationRecord, PauseDuration } from "@/lib/types";

export { dispatchDueNotifications } from "@/lib/dispatch";

function asRecord(row: NotificationRecord): NotificationRecord {
  return {
    ...row,
    recurrence_days: row.recurrence_days ?? [],
    paused_until: row.paused_until ?? null,
  };
}

function pausedUntilFor(duration: PauseDuration): string | null {
  const now = new Date();
  if (duration === "until_resume") return null;
  if (duration === "1h") return new Date(now.getTime() + 60 * 60_000).toISOString();
  if (duration === "1d") return new Date(now.getTime() + 24 * 60 * 60_000).toISOString();
  if (duration === "1w") return new Date(now.getTime() + 7 * 24 * 60 * 60_000).toISOString();
  if (duration === "tomorrow") return nextZonedMidnight(now, APP_TIMEZONE).toISOString();
  throw new Error("Choose how long to pause this reminder.");
}

export function parseNotificationInput(input: NotificationInput) {
  const title = input.title.trim();
  if (!title) throw new Error("Add a title for this notification.");
  if (!input.date || !input.time) throw new Error("Choose the date and time.");

  const timezone = APP_TIMEZONE;
  const scheduledAt = zonedLocalToUtc(input.date, input.time, timezone);
  if (Number.isNaN(scheduledAt.getTime())) {
    throw new Error("The date and time could not be read.");
  }

  const recurrenceType = input.recurrence_type || "once";
  const recurrenceInterval = Math.max(1, Number(input.recurrence_interval) || 1);
  const recurrenceDays = (input.recurrence_days ?? [])
    .map(Number)
    .filter((day) => day >= 0 && day <= 6);
  if (recurrenceType === "weekly" && recurrenceDays.length === 0) {
    throw new Error("Choose at least one weekday for a weekly reminder.");
  }
  const recurrenceCount = input.recurrence_count
    ? Math.max(1, Number(input.recurrence_count))
    : null;
  const recurrenceEndAt = input.recurrence_end_date
    ? zonedLocalToUtc(input.recurrence_end_date, "23:59", timezone).toISOString()
    : null;

  return {
    title,
    body: input.body.trim(),
    timezone,
    scheduled_at: scheduledAt.toISOString(),
    next_run_at: scheduledAt.toISOString(),
    recurrence_type: recurrenceType,
    recurrence_interval: recurrenceType === "once" ? 1 : recurrenceInterval,
    recurrence_unit: recurrenceType === "custom" ? input.recurrence_unit || "days" : null,
    recurrence_days: recurrenceType === "weekly" ? recurrenceDays : null,
    recurrence_end_at: recurrenceType === "once" ? null : recurrenceEndAt,
    recurrence_count: recurrenceType === "once" ? null : recurrenceCount,
    status: "active" as const,
    paused_until: null,
    updated_at: new Date().toISOString(),
  };
}

export async function listNotifications(): Promise<NotificationRecord[]> {
  try {
    await resumeExpiredPausesAndQueue();
  } catch (resumeError) {
    console.error(
      resumeError instanceof Error ? resumeError.message : "Could not resume expired pauses.",
    );
  }
  const { data, error } = await getSupabase()
    .from("notifications")
    .select("*")
    .order("next_run_at", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => asRecord(row as NotificationRecord));
}

export async function getNotification(id: string): Promise<NotificationRecord | null> {
  try {
    await resumeExpiredPausesAndQueue();
  } catch (resumeError) {
    console.error(
      resumeError instanceof Error ? resumeError.message : "Could not resume expired pauses.",
    );
  }
  const { data, error } = await getSupabase()
    .from("notifications")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? asRecord(data as NotificationRecord) : null;
}

export async function createNotification(
  input: NotificationInput,
): Promise<{
  notification: NotificationRecord;
  discordWarning: string | null;
  syncWarning: string | null;
}> {
  const payload = parseNotificationInput(input);
  const { data, error } = await getSupabase()
    .from("notifications")
    .insert(payload)
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  const created = asRecord(data as NotificationRecord);
  let syncWarning: string | null = null;
  try {
    await resyncNotification(created.id);
  } catch (syncError) {
    syncWarning =
      syncError instanceof Error ? syncError.message : "Could not queue the new reminder.";
    console.error(syncWarning);
  }
  const discordWarning = await trySendNotificationDiscordMessage(
    [
      "**Notification created**",
      created.title,
      created.body,
      `When: ${formatWhen(created.next_run_at)} IST`,
      `Repeat: ${describeRecurrence(created)}`,
    ]
      .filter(Boolean)
      .join("\n"),
  );
  return { notification: created, discordWarning, syncWarning };
}

export async function updateNotification(
  id: string,
  input: NotificationInput,
): Promise<{
  notification: NotificationRecord;
  discordWarning: string | null;
  syncWarning: string | null;
}> {
  const payload = parseNotificationInput(input);
  const { data, error } = await getSupabase()
    .from("notifications")
    .update({ ...payload, occurrence_count: 0, last_sent_at: null })
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  const updated = asRecord(data as NotificationRecord);
  let syncWarning: string | null = null;
  try {
    await resetNotificationSchedule(updated.id);
    await resyncNotification(updated.id);
  } catch (syncError) {
    syncWarning =
      syncError instanceof Error ? syncError.message : "Could not resync the reminder.";
    console.error(syncWarning);
  }
  const discordWarning = await trySendNotificationDiscordMessage(
    [
      "**Notification updated**",
      updated.title,
      updated.body,
      `When: ${formatWhen(updated.next_run_at)} IST`,
      `Repeat: ${describeRecurrence(updated)}`,
    ]
      .filter(Boolean)
      .join("\n"),
  );
  return { notification: updated, discordWarning, syncWarning };
}

export async function pauseNotification(
  id: string,
  duration: PauseDuration,
): Promise<NotificationRecord> {
  const existing = await getNotification(id);
  if (!existing) throw new Error("Notification not found.");
  if (existing.status === "completed") {
    throw new Error("This reminder is already finished.");
  }

  const { data, error } = await getSupabase()
    .from("notifications")
    .update({
      status: "paused",
      paused_until: pausedUntilFor(duration),
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  try {
    await resyncNotification(id);
  } catch (syncError) {
    console.error(syncError instanceof Error ? syncError.message : "Could not pause reminder queue.");
  }
  return asRecord(data as NotificationRecord);
}

export async function resumeNotification(id: string): Promise<NotificationRecord> {
  const existing = await getNotification(id);
  if (!existing) throw new Error("Notification not found.");
  if (existing.status === "completed") {
    throw new Error("This reminder is already finished.");
  }

  const { data, error } = await getSupabase()
    .from("notifications")
    .update({
      status: "active",
      paused_until: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  try {
    await resyncNotification(id);
  } catch (syncError) {
    console.error(syncError instanceof Error ? syncError.message : "Could not resume reminder queue.");
  }
  return asRecord(data as NotificationRecord);
}

export async function deleteNotification(
  id: string,
): Promise<{ discordWarning: string | null }> {
  const existing = await getNotification(id);
  const { error } = await getSupabase().from("notifications").delete().eq("id", id);
  if (error) throw new Error(error.message);
  if (!existing) return { discordWarning: null };
  const discordWarning = await trySendNotificationDiscordMessage(
    `**Notification deleted**\n${existing.title}`,
  );
  return { discordWarning };
}

