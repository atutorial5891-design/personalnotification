export type RecurrenceType = "once" | "daily" | "weekly" | "monthly" | "yearly" | "custom";
export type RecurrenceUnit = "minutes" | "hours" | "days" | "weeks" | "months" | "years";
export type NotificationStatus = "active" | "paused" | "completed";
export type PauseDuration = "1h" | "tomorrow" | "1d" | "1w" | "until_resume";
export type QueueStatus = "pending" | "sent" | "cancelled" | "failed";

export type NotificationRecord = {
  id: string;
  title: string;
  body: string;
  timezone: string;
  scheduled_at: string;
  next_run_at: string;
  recurrence_type: RecurrenceType;
  recurrence_interval: number;
  recurrence_unit: RecurrenceUnit | null;
  recurrence_days: number[] | null;
  recurrence_end_at: string | null;
  recurrence_count: number | null;
  occurrence_count: number;
  status: NotificationStatus;
  paused_until: string | null;
  last_sent_at: string | null;
  created_at: string;
  updated_at: string;
};

export type QueueRecord = {
  id: string;
  notification_id: string;
  scheduled_for: string;
  title: string;
  body: string;
  status: QueueStatus;
  workflow_run_id: string | null;
  sent_at: string | null;
  error: string | null;
  created_at: string;
  updated_at: string;
};

export type NotificationInput = {
  title: string;
  body: string;
  timezone: string;
  date: string;
  time: string;
  recurrence_type: RecurrenceType;
  recurrence_interval: number;
  recurrence_unit: RecurrenceUnit | null;
  recurrence_days: number[];
  recurrence_end_date: string;
  recurrence_count: string;
};
