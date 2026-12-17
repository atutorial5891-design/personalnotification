"use client";

import { FormEvent, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { NotificationInput, NotificationRecord, RecurrenceType } from "@/lib/types";
import { toDateAndTime } from "@/lib/time";
import { APP_TIMEZONE, APP_TIMEZONE_LABEL } from "@/lib/timezone";

const WEEKDAYS = [
  { id: 0, label: "Sun" },
  { id: 1, label: "Mon" },
  { id: 2, label: "Tue" },
  { id: 3, label: "Wed" },
  { id: 4, label: "Thu" },
  { id: 5, label: "Fri" },
  { id: 6, label: "Sat" },
];

function defaultValues(existing?: NotificationRecord): NotificationInput {
  const timezone = APP_TIMEZONE;
  const when = existing
    ? toDateAndTime(existing.next_run_at, timezone)
    : toDateAndTime(new Date(Date.now() + 60 * 60 * 1000).toISOString(), timezone);

  return {
    title: existing?.title ?? "",
    body: existing?.body ?? "",
    timezone,
    date: when.date,
    time: when.time,
    recurrence_type: existing?.recurrence_type ?? "once",
    recurrence_interval: existing?.recurrence_interval ?? 1,
    recurrence_unit: existing?.recurrence_unit ?? "days",
    recurrence_days: existing?.recurrence_days ?? [],
    recurrence_end_date: existing?.recurrence_end_at
      ? toDateAndTime(existing.recurrence_end_at, timezone).date
      : "",
    recurrence_count: existing?.recurrence_count ? String(existing.recurrence_count) : "",
  };
}

export function NotificationForm({ existing }: { existing?: NotificationRecord }) {
  const router = useRouter();
  const initial = useMemo(() => defaultValues(existing), [existing]);
  const [form, setForm] = useState<NotificationInput>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function update<K extends keyof NotificationInput>(key: K, value: NotificationInput[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function toggleDay(day: number) {
    setForm((current) => {
      const selected = current.recurrence_days.includes(day)
        ? current.recurrence_days.filter((item) => item !== day)
        : [...current.recurrence_days, day].sort();
      return { ...current, recurrence_days: selected };
    });
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (form.recurrence_type === "weekly" && form.recurrence_days.length === 0) {
      setError("Choose at least one weekday for a weekly reminder.");
      return;
    }
    setBusy(true);
    setError("");
    const response = await fetch(
      existing ? `/api/notifications/${existing.id}` : "/api/notifications",
      {
        method: existing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      },
    );
    const data = (await response.json()) as {
      error?: string;
      discordWarning?: string | null;
      syncWarning?: string | null;
    };
    setBusy(false);
    if (!response.ok) {
      setError(data.error || "Could not save notification.");
      return;
    }
    if (data.syncWarning) {
      setError(`Saved, but the reminder was not queued yet: ${data.syncWarning}`);
      return;
    }
    if (data.discordWarning) {
      setError(`Saved, but Discord did not receive the event: ${data.discordWarning}`);
      return;
    }
    router.push("/notifications");
    router.refresh();
  }

  async function onDelete() {
    if (!existing) return;
    if (!window.confirm(`Are you sure you want to delete ${existing.title}?`)) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/notifications/${existing.id}`, { method: "DELETE" });
      const data = (await response.json()) as { error?: string; discordWarning?: string | null };
      if (!response.ok) {
        setError(data.error || "Could not delete notification.");
        return;
      }
      if (data.discordWarning) {
        setError(`Deleted, but Discord did not receive the event: ${data.discordWarning}`);
        return;
      }
      router.push("/notifications");
      router.refresh();
    } catch {
      setError("Could not delete notification.");
    } finally {
      setBusy(false);
    }
  }

  const repeating = form.recurrence_type !== "once";

  return (
    <form className="card" onSubmit={onSubmit}>
      <div className="field">
        <label htmlFor="title">What is this notification about?</label>
        <input
          id="title"
          value={form.title}
          onChange={(event) => update("title", event.target.value)}
          placeholder="Pay electricity bill"
          required
        />
      </div>

      <div className="field">
        <label htmlFor="body">Details</label>
        <textarea
          id="body"
          value={form.body}
          onChange={(event) => update("body", event.target.value)}
          placeholder="Any extra note you want in Discord"
        />
      </div>

      <div className="field">
        <label htmlFor="date">Date</label>
        <input
          id="date"
          type="date"
          value={form.date}
          onChange={(event) => update("date", event.target.value)}
          required
        />
      </div>

      <div className="field">
        <label htmlFor="time">Time</label>
        <input
          id="time"
          type="time"
          value={form.time}
          onChange={(event) => update("time", event.target.value)}
          required
        />
      </div>

      <p className="muted">All times are in {APP_TIMEZONE_LABEL} ({APP_TIMEZONE}).</p>

      <fieldset className="field">
        <legend>Repeat</legend>
        <div className="chip-row">
          {(["once", "daily", "weekly", "monthly", "yearly", "custom"] as RecurrenceType[]).map((type) => (
            <button
              key={type}
              type="button"
              className={`chip ${form.recurrence_type === type ? "active" : ""}`}
              onClick={() => update("recurrence_type", type)}
            >
              {type === "once" ? "One time" : type[0].toUpperCase() + type.slice(1)}
            </button>
          ))}
        </div>
      </fieldset>

      {repeating ? (
        <>
          {form.recurrence_type !== "weekly" ? (
            <div className="field">
              <label htmlFor="interval">Every</label>
              <input
                id="interval"
                type="number"
                min={1}
                value={form.recurrence_interval}
                onChange={(event) => update("recurrence_interval", Number(event.target.value))}
              />
            </div>
          ) : null}

          {form.recurrence_type === "custom" ? (
            <div className="field">
              <label htmlFor="unit">Unit</label>
              <select
                id="unit"
                value={form.recurrence_unit ?? "days"}
                onChange={(event) =>
                  update("recurrence_unit", event.target.value as NotificationInput["recurrence_unit"])
                }
              >
                <option value="minutes">Minutes</option>
                <option value="hours">Hours</option>
                <option value="days">Days</option>
                <option value="weeks">Weeks</option>
                <option value="months">Months</option>
                <option value="years">Years</option>
              </select>
            </div>
          ) : null}

          {form.recurrence_type === "weekly" ? (
            <fieldset className="field">
              <legend>Days of week</legend>
              <div className="chip-row">
                {WEEKDAYS.map((day) => (
                  <button
                    key={day.id}
                    type="button"
                    className={`chip ${form.recurrence_days.includes(day.id) ? "active" : ""}`}
                    onClick={() => toggleDay(day.id)}
                  >
                    {day.label}
                  </button>
                ))}
              </div>
            </fieldset>
          ) : null}

          <div className="field">
            <label htmlFor="end-date">End date (optional)</label>
            <input
              id="end-date"
              type="date"
              value={form.recurrence_end_date}
              onChange={(event) => update("recurrence_end_date", event.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="count">Stop after this many times (optional)</label>
            <input
              id="count"
              type="number"
              min={1}
              value={form.recurrence_count}
              onChange={(event) => update("recurrence_count", event.target.value)}
              placeholder="Leave empty to keep repeating"
            />
          </div>
        </>
      ) : null}

      {error ? <p className="error">{error}</p> : null}

      <button className="btn btn-primary" type="submit" disabled={busy}>
        {existing ? "Save changes" : "Add notification"}
      </button>

      {existing ? (
        <button
          className="btn btn-danger"
          type="button"
          onClick={onDelete}
          disabled={busy}
          style={{ marginTop: "0.7rem" }}
        >
          Delete notification
        </button>
      ) : null}
    </form>
  );
}
