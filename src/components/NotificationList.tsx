"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { describeRecurrence } from "@/lib/recurrence";
import { formatWhen } from "@/lib/format";
import type { NotificationRecord, PauseDuration } from "@/lib/types";

const PAUSE_CHOICES: { id: PauseDuration; label: string }[] = [
  { id: "1h", label: "Pause 1 hour" },
  { id: "tomorrow", label: "Until tomorrow" },
  { id: "1d", label: "Pause 1 day" },
  { id: "1w", label: "Pause 1 week" },
  { id: "until_resume", label: "Stop" },
];

function statusLabel(notification: NotificationRecord): string {
  if (notification.status === "paused" && notification.paused_until) {
    return `paused until ${formatWhen(notification.paused_until)} IST`;
  }
  if (notification.status === "paused") return "stopped";
  return notification.status;
}

export function NotificationList() {
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [openPauseId, setOpenPauseId] = useState("");

  async function loadNotifications() {
    const response = await fetch("/api/notifications");
    const data = (await response.json()) as {
      notifications?: NotificationRecord[];
      error?: string;
    };
    if (!response.ok) throw new Error(data.error || "Could not load notifications.");
    return data.notifications ?? [];
  }

  useEffect(() => {
    fetch("/api/notifications")
      .then(async (response) => {
        const data = (await response.json()) as {
          notifications?: NotificationRecord[];
          error?: string;
        };
        if (!response.ok) throw new Error(data.error || "Could not load notifications.");
        setNotifications(data.notifications ?? []);
      })
      .catch((loadError: unknown) => {
        setError(loadError instanceof Error ? loadError.message : "Could not load notifications.");
      })
      .finally(() => setLoading(false));
  }, []);

  async function pauseNotification(id: string, duration: PauseDuration) {
    setBusyId(id);
    setError("");
    const response = await fetch(`/api/notifications/${id}/pause`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ duration }),
    });
    const data = (await response.json()) as { error?: string };
    setBusyId("");
    if (!response.ok) {
      setError(data.error || "Could not pause notification.");
      return;
    }
    setOpenPauseId("");
    setNotifications(await loadNotifications());
  }

  async function resumeNotification(id: string) {
    setBusyId(id);
    setError("");
    const response = await fetch(`/api/notifications/${id}/resume`, { method: "POST" });
    const data = (await response.json()) as { error?: string };
    setBusyId("");
    if (!response.ok) {
      setError(data.error || "Could not resume notification.");
      return;
    }
    setNotifications(await loadNotifications());
  }

  if (loading) return <p className="muted">Loading notifications...</p>;
  if (error && notifications.length === 0) return <p className="error">{error}</p>;
  if (notifications.length === 0) {
    return (
      <section className="card">
        <p style={{ marginTop: 0 }}>No notifications yet.</p>
        <Link href="/notifications/new" className="btn btn-primary" style={{ textDecoration: "none" }}>
          Add the first one
        </Link>
      </section>
    );
  }

  return (
    <section className="card">
      {error ? <p className="error">{error}</p> : null}
      {notifications.map((notification) => {
        const busy = busyId === notification.id;
        const canControl = notification.status !== "completed";
        return (
          <article className="list-item" key={notification.id}>
            <strong>{notification.title}</strong>
            <span className="muted">{notification.body || "No extra details"}</span>
            <span>{formatWhen(notification.next_run_at)} IST</span>
            <span className="muted">
              {describeRecurrence(notification)} · {statusLabel(notification)}
              {notification.last_sent_at
                ? ` · last sent ${formatWhen(notification.last_sent_at)} IST`
                : " · not sent yet"}
            </span>
            <div className="list-actions">
              <Link href={`/notifications/${notification.id}`}>Edit</Link>
              {canControl && notification.status === "paused" ? (
                <button
                  type="button"
                  className="text-btn"
                  disabled={busy}
                  onClick={() => resumeNotification(notification.id)}
                >
                  Resume
                </button>
              ) : null}
              {canControl && notification.status === "active" ? (
                <button
                  type="button"
                  className="text-btn"
                  disabled={busy}
                  onClick={() =>
                    setOpenPauseId((current) => (current === notification.id ? "" : notification.id))
                  }
                >
                  Pause or stop
                </button>
              ) : null}
            </div>
            {openPauseId === notification.id ? (
              <div className="chip-row">
                {PAUSE_CHOICES.map((choice) => (
                  <button
                    key={choice.id}
                    type="button"
                    className="chip"
                    disabled={busy}
                    onClick={() => pauseNotification(notification.id, choice.id)}
                  >
                    {choice.label}
                  </button>
                ))}
              </div>
            ) : null}
          </article>
        );
      })}
    </section>
  );
}
