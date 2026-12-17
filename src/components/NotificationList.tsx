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

async function readJson<T>(response: Response): Promise<T> {
  try {
    return (await response.json()) as T;
  } catch {
    return {} as T;
  }
}

export function NotificationList() {
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [busyId, setBusyId] = useState("");
  const [openPauseId, setOpenPauseId] = useState("");
  const [deleteConfirmId, setDeleteConfirmId] = useState("");
  const locked = Boolean(busyId);

  async function loadNotifications() {
    const response = await fetch("/api/notifications");
    const data = await readJson<{
      notifications?: NotificationRecord[];
      error?: string;
    }>(response);
    if (!response.ok) throw new Error(data.error || "Could not load notifications.");
    return data.notifications ?? [];
  }

  useEffect(() => {
    fetch("/api/notifications")
      .then(async (response) => {
        const data = await readJson<{
          notifications?: NotificationRecord[];
          error?: string;
        }>(response);
        if (!response.ok) throw new Error(data.error || "Could not load notifications.");
        setNotifications(data.notifications ?? []);
        setReady(true);
      })
      .catch((loadError: unknown) => {
        setError(loadError instanceof Error ? loadError.message : "Could not load notifications.");
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!deleteConfirmId) return;
    document.getElementById(`cancel-delete-${deleteConfirmId}`)?.focus();
  }, [deleteConfirmId]);

  async function pauseNotification(id: string, duration: PauseDuration) {
    if (busyId) return;
    setBusyId(id);
    setError("");
    try {
      const response = await fetch(`/api/notifications/${id}/pause`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ duration }),
      });
      const data = await readJson<{ error?: string }>(response);
      if (!response.ok) {
        setError(data.error || "Could not pause notification.");
        return;
      }
      setOpenPauseId("");
      setNotifications(await loadNotifications());
    } catch {
      setError("Could not pause notification.");
    } finally {
      setBusyId("");
    }
  }

  async function resumeNotification(id: string) {
    if (busyId) return;
    setBusyId(id);
    setError("");
    try {
      const response = await fetch(`/api/notifications/${id}/resume`, { method: "POST" });
      const data = await readJson<{ error?: string }>(response);
      if (!response.ok) {
        setError(data.error || "Could not resume notification.");
        return;
      }
      setNotifications(await loadNotifications());
    } catch {
      setError("Could not resume notification.");
    } finally {
      setBusyId("");
    }
  }

  async function deleteNotification(id: string) {
    if (busyId) return;
    setBusyId(id);
    setError("");
    try {
      const response = await fetch(`/api/notifications/${id}`, { method: "DELETE" });
      const data = await readJson<{ error?: string; discordWarning?: string | null }>(response);
      if (!response.ok) {
        setError(data.error || "Could not delete notification.");
        return;
      }
      setDeleteConfirmId("");
      setOpenPauseId("");
      setNotifications((current) => current.filter((item) => item.id !== id));
      try {
        setNotifications(await loadNotifications());
      } catch {
        setError("Deleted. Refresh the list to see the latest reminders.");
      }
      if (data.discordWarning) {
        setError(`Deleted, but Discord did not receive the event: ${data.discordWarning}`);
      }
    } catch {
      setError("Could not delete notification.");
    } finally {
      setBusyId("");
    }
  }

  if (loading) return <p className="muted">Loading notifications...</p>;
  if (!ready) return <p className="error">{error || "Could not load notifications."}</p>;
  if (notifications.length === 0) {
    return (
      <>
        {error ? <p className="error">{error}</p> : null}
        <section className="card">
          <p style={{ marginTop: 0 }}>No notifications yet.</p>
          <Link
            href="/notifications/new"
            className="btn btn-primary"
            style={{ textDecoration: "none" }}
          >
            Add the first one
          </Link>
        </section>
      </>
    );
  }

  return (
    <section className="card">
      {error ? <p className="error">{error}</p> : null}
      {notifications.map((notification) => {
        const busy = busyId === notification.id;
        const canControl = notification.status !== "completed";
        const confirming = deleteConfirmId === notification.id;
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
                  disabled={locked}
                  onClick={() => resumeNotification(notification.id)}
                >
                  Resume
                </button>
              ) : null}
              {canControl && notification.status === "active" ? (
                <button
                  type="button"
                  className="text-btn"
                  disabled={locked}
                  onClick={() => {
                    setDeleteConfirmId("");
                    setOpenPauseId((current) => (current === notification.id ? "" : notification.id));
                  }}
                >
                  Pause or stop
                </button>
              ) : null}
              <button
                type="button"
                className="text-btn text-btn-danger"
                disabled={locked}
                onClick={() => {
                  setOpenPauseId("");
                  setDeleteConfirmId(notification.id);
                }}
              >
                Delete
              </button>
            </div>
            {openPauseId === notification.id ? (
              <div className="chip-row">
                {PAUSE_CHOICES.map((choice) => (
                  <button
                    key={choice.id}
                    type="button"
                    className="chip"
                    disabled={locked}
                    onClick={() => pauseNotification(notification.id, choice.id)}
                  >
                    {choice.label}
                  </button>
                ))}
              </div>
            ) : null}
            {confirming ? (
              <div
                className="delete-confirm"
                role="alertdialog"
                aria-labelledby={`delete-${notification.id}`}
                onKeyDown={(event) => {
                  if (event.key === "Escape" && !locked) setDeleteConfirmId("");
                }}
              >
                <p id={`delete-${notification.id}`}>
                  Are you sure you want to delete {notification.title}?
                </p>
                <div className="list-actions">
                  <button
                    id={`cancel-delete-${notification.id}`}
                    type="button"
                    className="text-btn"
                    disabled={locked}
                    onClick={() => setDeleteConfirmId("")}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="text-btn text-btn-danger"
                    disabled={locked}
                    onClick={() => deleteNotification(notification.id)}
                  >
                    {busy ? "Deleting..." : "Delete"}
                  </button>
                </div>
              </div>
            ) : null}
          </article>
        );
      })}
    </section>
  );
}
