"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { describeRecurrence } from "@/lib/recurrence";
import { formatWhen } from "@/lib/format";
import type { NotificationRecord } from "@/lib/types";

export function NotificationList() {
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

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

  if (loading) return <p className="muted">Loading notifications...</p>;
  if (error) return <p className="error">{error}</p>;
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
      {notifications.map((notification) => (
        <article className="list-item" key={notification.id}>
          <strong>{notification.title}</strong>
          <span className="muted">{notification.body || "No extra details"}</span>
          <span>{formatWhen(notification.next_run_at)} IST</span>
          <span className="muted">
            {describeRecurrence(notification)} · {notification.status}
          </span>
          <Link href={`/notifications/${notification.id}`}>Edit</Link>
        </article>
      ))}
    </section>
  );
}
