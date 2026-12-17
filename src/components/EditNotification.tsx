"use client";

import { useEffect, useState } from "react";
import { NotificationForm } from "@/components/NotificationForm";
import type { NotificationRecord } from "@/lib/types";

export function EditNotification({ id }: { id: string }) {
  const [notification, setNotification] = useState<NotificationRecord | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch(`/api/notifications/${id}`)
      .then(async (response) => {
        const data = (await response.json()) as {
          notification?: NotificationRecord;
          error?: string;
        };
        if (!response.ok) throw new Error(data.error || "Could not load notification.");
        setNotification(data.notification ?? null);
      })
      .catch((loadError: unknown) => {
        setError(loadError instanceof Error ? loadError.message : "Could not load notification.");
      });
  }, [id]);

  if (error) return <p className="error">{error}</p>;
  if (!notification) return <p className="muted">Loading...</p>;
  return <NotificationForm existing={notification} />;
}
