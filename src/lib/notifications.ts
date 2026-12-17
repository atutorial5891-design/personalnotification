import { getSupabase } from "@/lib/supabase";
import {
  sendNotificationDiscordMessage,
  trySendNotificationDiscordMessage,
  formatWhen,
} from "@/lib/discord";
import { computeNextRun, describeRecurrence, shouldComplete } from "@/lib/recurrence";
import { zonedLocalToUtc } from "@/lib/time";
import { APP_TIMEZONE } from "@/lib/timezone";
import type { NotificationInput, NotificationRecord } from "@/lib/types";

function asRecord(row: NotificationRecord): NotificationRecord {
  return {
    ...row,
    recurrence_days: row.recurrence_days ?? [],
  };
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
    updated_at: new Date().toISOString(),
  };
}

export async function listNotifications(): Promise<NotificationRecord[]> {
  const { data, error } = await getSupabase()
    .from("notifications")
    .select("*")
    .order("next_run_at", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => asRecord(row as NotificationRecord));
}

export async function getNotification(id: string): Promise<NotificationRecord | null> {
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
): Promise<{ notification: NotificationRecord; discordWarning: string | null }> {
  const payload = parseNotificationInput(input);
  const { data, error } = await getSupabase()
    .from("notifications")
    .insert(payload)
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  const created = asRecord(data as NotificationRecord);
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
  return { notification: created, discordWarning };
}

export async function updateNotification(
  id: string,
  input: NotificationInput,
): Promise<{ notification: NotificationRecord; discordWarning: string | null }> {
  const payload = parseNotificationInput(input);
  const { data, error } = await getSupabase()
    .from("notifications")
    .update({ ...payload, occurrence_count: 0, last_sent_at: null })
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  const updated = asRecord(data as NotificationRecord);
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
  return { notification: updated, discordWarning };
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

async function advanceDeliveredNotification(notification: NotificationRecord): Promise<void> {
  const occurrenceCount = notification.occurrence_count + 1;
  const nextRun = computeNextRun(notification, notification.next_run_at);
  const completed = shouldComplete(notification, nextRun, occurrenceCount);

  const { error } = await getSupabase()
    .from("notifications")
    .update({
      occurrence_count: occurrenceCount,
      last_sent_at: new Date().toISOString(),
      next_run_at: completed || !nextRun ? notification.next_run_at : nextRun.toISOString(),
      status: completed ? "completed" : "active",
      updated_at: new Date().toISOString(),
    })
    .eq("id", notification.id);
  if (error) throw new Error(error.message);
}

export async function dispatchDueNotifications(): Promise<{
  sent: number;
  skipped: number;
  failed: number;
}> {
  const now = new Date().toISOString();
  const { data, error } = await getSupabase()
    .from("notifications")
    .select("*")
    .eq("status", "active")
    .lte("next_run_at", now)
    .order("next_run_at", { ascending: true })
    .limit(50);
  if (error) throw new Error(error.message);

  let sent = 0;
  const skipped = 0;
  let failed = 0;

  for (const row of data ?? []) {
    const notification = asRecord(row as NotificationRecord);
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
        failed += 1;
        continue;
      }

      const existing = await getSupabase()
        .from("notification_deliveries")
        .select("id, discord_ok")
        .eq("notification_id", notification.id)
        .eq("scheduled_for", notification.next_run_at)
        .maybeSingle();

      if (existing.error || !existing.data) {
        failed += 1;
        continue;
      }
      if (existing.data.discord_ok) {
        try {
          await advanceDeliveredNotification(notification);
          sent += 1;
        } catch (advanceError) {
          failed += 1;
          console.error(advanceError instanceof Error ? advanceError.message : "Advance failed");
        }
        continue;
      }
      deliveryId = existing.data.id;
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

      await advanceDeliveredNotification(notification);
      sent += 1;
    } catch (dispatchError) {
      failed += 1;
      const message =
        dispatchError instanceof Error ? dispatchError.message : "Dispatch failed";
      if (deliveryId) {
        await getSupabase()
          .from("notification_deliveries")
          .update({ discord_ok: discordSent, error: discordSent ? null : message })
          .eq("id", deliveryId);
      }
      console.error(message);
    }
  }

  return { sent, skipped, failed };
}
