import type { NotificationRecord, RecurrenceType, RecurrenceUnit } from "@/lib/types";
import { addZonedDays, addZonedMonths, addZonedYears, weekdayInZone } from "@/lib/time";
import { APP_TIMEZONE } from "@/lib/timezone";

export function describeRecurrence(notification: Pick<
  NotificationRecord,
  "recurrence_type" | "recurrence_interval" | "recurrence_unit" | "recurrence_days"
>): string {
  const interval = notification.recurrence_interval || 1;
  switch (notification.recurrence_type) {
    case "once":
      return "One time";
    case "daily":
      return interval === 1 ? "Every day" : `Every ${interval} days`;
    case "weekly": {
      const days = (notification.recurrence_days ?? [])
        .map((day) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][day])
        .filter(Boolean)
        .join(", ");
      return days ? `Weekly on ${days}` : "Every week";
    }
    case "monthly":
      return interval === 1 ? "Every month" : `Every ${interval} months`;
    case "yearly":
      return interval === 1 ? "Every year" : `Every ${interval} years`;
    case "custom":
      return `Every ${interval} ${notification.recurrence_unit ?? "days"}`;
    default:
      return "One time";
  }
}

function addCustom(
  from: Date,
  interval: number,
  unit: RecurrenceUnit | null,
  timeZone: string,
): Date {
  switch (unit) {
    case "minutes":
      return new Date(from.getTime() + interval * 60_000);
    case "hours":
      return new Date(from.getTime() + interval * 3_600_000);
    case "weeks":
      return addZonedDays(from, interval * 7, timeZone);
    case "months":
      return addZonedMonths(from, interval, timeZone);
    case "years":
      return addZonedYears(from, interval, timeZone);
    case "days":
    default:
      return addZonedDays(from, interval, timeZone);
  }
}

export function computeNextRun(
  notification: Pick<
    NotificationRecord,
    | "timezone"
    | "recurrence_type"
    | "recurrence_interval"
    | "recurrence_unit"
    | "recurrence_days"
  >,
  fromIso: string,
): Date | null {
  const from = new Date(fromIso);
  const interval = notification.recurrence_interval || 1;
  const type: RecurrenceType = notification.recurrence_type;
  const timeZone = APP_TIMEZONE;

  if (type === "once") return null;
  if (type === "daily") return addZonedDays(from, interval, timeZone);
  if (type === "monthly") return addZonedMonths(from, interval, timeZone);
  if (type === "yearly") return addZonedYears(from, interval, timeZone);
  if (type === "custom") {
    return addCustom(from, interval, notification.recurrence_unit, timeZone);
  }

  const selected = (notification.recurrence_days ?? []).filter((day) => day >= 0 && day <= 6);
  const days = selected.length > 0 ? selected : [weekdayInZone(from, timeZone)];
  for (let offset = 1; offset <= 14; offset += 1) {
    const candidate = addZonedDays(from, offset, timeZone);
    if (days.includes(weekdayInZone(candidate, timeZone))) {
      return candidate;
    }
  }
  return addZonedDays(from, 7, timeZone);
}

export function shouldComplete(
  notification: Pick<
    NotificationRecord,
    "recurrence_type" | "recurrence_end_at" | "recurrence_count" | "occurrence_count"
  >,
  nextRun: Date | null,
  occurrenceCount: number,
): boolean {
  if (notification.recurrence_type === "once" || !nextRun) return true;
  if (notification.recurrence_count && occurrenceCount >= notification.recurrence_count) {
    return true;
  }
  if (notification.recurrence_end_at && nextRun > new Date(notification.recurrence_end_at)) {
    return true;
  }
  return false;
}
