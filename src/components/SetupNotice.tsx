"use client";

import { useEffect, useState } from "react";
import { setupDisplayName } from "@/lib/login-flow";

export type SetupStatus = {
  ready: boolean;
  missing: string[];
  otpWebhookConfigured: boolean;
  notificationWebhookConfigured: boolean;
  tablesReady: boolean | null;
  publishableKeyAccepted: boolean | null;
  schemaApplied?: string[];
  detail: string;
};

export function useSetupStatus() {
  const [setup, setSetup] = useState<SetupStatus | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    fetch("/api/setup/status")
      .then(async (response) => {
        if (!response.ok) {
          setSetup(null);
          return;
        }
        const data = (await response.json()) as SetupStatus;
        setSetup(data);
      })
      .catch(() => {
        setSetup(null);
      })
      .finally(() => {
        setLoaded(true);
      });
  }, []);

  return { setup, loaded };
}

export function SetupNotice({ setup }: { setup: SetupStatus | null }) {
  return (
    <>
      {setup?.schemaApplied && setup.schemaApplied.length > 0 ? (
        <p className="muted">Created or updated tables: {setup.schemaApplied.join(", ")}</p>
      ) : null}

      {setup && !setup.ready ? (
        <section className="card" style={{ marginTop: "1.1rem" }}>
          <strong>Setup still needed</strong>
          {setup.missing.length > 0 ? (
            <p className="muted">Missing: {setup.missing.map(setupDisplayName).join(", ")}</p>
          ) : null}
          {!setup.otpWebhookConfigured && !setup.missing.includes("DISCORD_OTP_WEBHOOK_URL") ? (
            <p className="error">The login webhook URL is not valid.</p>
          ) : null}
          {!setup.notificationWebhookConfigured &&
          !setup.missing.includes("DISCORD_NOTIFICATION_WEBHOOK_URL") ? (
            <p className="error">The notification webhook URL is not valid.</p>
          ) : null}
          {setup.tablesReady === false ? (
            <p className="error">
              {setup.detail && setup.detail !== "Supabase rejected SUPABASE_PUBLISHABLE_KEY."
                ? setup.detail
                : "Supabase tables are not ready. Add SUPABASE_DB_URL so the app can create them."}
            </p>
          ) : null}
          {setup.publishableKeyAccepted === false ? (
            <p className="error">Supabase rejected SUPABASE_PUBLISHABLE_KEY.</p>
          ) : null}
        </section>
      ) : null}
    </>
  );
}
