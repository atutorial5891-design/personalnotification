"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

type SetupStatus = {
  ready: boolean;
  missing: string[];
  otpWebhookConfigured: boolean;
  notificationWebhookConfigured: boolean;
  tablesReady: boolean | null;
  publishableKeyAccepted: boolean | null;
  schemaApplied?: string[];
  detail: string;
};

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [code, setCode] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [setup, setSetup] = useState<SetupStatus | null>(null);

  useEffect(() => {
    fetch("/api/setup/status")
      .then(async (response) => {
        const data = (await response.json()) as SetupStatus;
        setSetup(data);
      })
      .catch(() => {
        setSetup(null);
      });
  }, []);

  async function requestOtp() {
    setBusy(true);
    setError("");
    setMessage("");
    const response = await fetch("/api/auth/request-otp", { method: "POST" });
    const data = (await response.json()) as { error?: string };
    setBusy(false);
    if (!response.ok) {
      setError(data.error || "Could not send OTP.");
      return;
    }
    setOtpSent(true);
    setMessage("OTP sent to the Discord login channel. Check DISCORD_OTP_WEBHOOK_URL.");
  }

  async function verifyOtp(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const response = await fetch("/api/auth/verify-otp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
    });
    const data = (await response.json()) as { error?: string };
    setBusy(false);
    if (!response.ok) {
      setError(data.error || "Could not verify OTP.");
      return;
    }
    const next = searchParams.get("next");
    const safeNext =
      next && next.startsWith("/") && !next.startsWith("//") ? next : "/notifications/new";
    router.replace(safeNext);
    router.refresh();
  }

  return (
    <main className="app-shell">
      <p className="muted" style={{ marginBottom: "0.4rem" }}>
        Private dashboard
      </p>
      <h1 style={{ fontSize: "2rem", lineHeight: 1.1, margin: "0 0 0.6rem" }}>
        Personal Notification
      </h1>
      <p className="muted" style={{ marginTop: 0 }}>
        Login OTPs go to the OTP webhook. Reminders go to the notification webhook.
      </p>

      {setup?.schemaApplied && setup.schemaApplied.length > 0 ? (
        <p className="muted">Created or updated tables: {setup.schemaApplied.join(", ")}</p>
      ) : null}

      {setup && !setup.ready ? (
        <section className="card" style={{ marginTop: "1.1rem" }}>
          <strong>Setup still needed</strong>
          {setup.missing.length > 0 ? (
            <p className="muted">Missing: {setup.missing.join(", ")}</p>
          ) : null}
          {!setup.otpWebhookConfigured && !setup.missing.includes("DISCORD_OTP_WEBHOOK_URL") ? (
            <p className="error">DISCORD_OTP_WEBHOOK_URL is not a valid Discord webhook URL.</p>
          ) : null}
          {!setup.notificationWebhookConfigured &&
          !setup.missing.includes("DISCORD_NOTIFICATION_WEBHOOK_URL") ? (
            <p className="error">
              DISCORD_NOTIFICATION_WEBHOOK_URL is not a valid Discord webhook URL.
            </p>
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

      <section className="card" style={{ marginTop: "1.4rem" }}>
        <button
          className="btn btn-primary"
          type="button"
          onClick={requestOtp}
          disabled={busy || (setup !== null && !setup.ready)}
        >
          {otpSent ? "Send a new OTP" : "Send OTP to Discord"}
        </button>

        {otpSent ? (
          <form onSubmit={verifyOtp} style={{ marginTop: "1.1rem" }}>
            <div className="field">
              <label htmlFor="otp">Enter OTP</label>
              <input
                id="otp"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="6-digit code"
              />
            </div>
            <button className="btn btn-secondary" type="submit" disabled={busy || code.length !== 6}>
              Unlock dashboard
            </button>
          </form>
        ) : null}

        {message ? <p style={{ marginBottom: 0 }}>{message}</p> : null}
        {error ? <p className="error">{error}</p> : null}
      </section>
    </main>
  );
}
