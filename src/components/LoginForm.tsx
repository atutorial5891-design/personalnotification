"use client";

import { FormEvent, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { SetupNotice, useSetupStatus } from "@/components/SetupNotice";
import { readJsonError } from "@/lib/login-flow";

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { setup, loaded: setupLoaded } = useSetupStatus();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function requestOtp() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/request-otp", { method: "POST" });
      if (!response.ok) {
        setError(await readJsonError(response, "Could not send OTP."));
      }
    } catch {
      setError("Could not send OTP.");
    } finally {
      setBusy(false);
    }
  }

  async function verifyOtp(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      if (!response.ok) {
        setError(await readJsonError(response, "Could not verify OTP."));
        return;
      }
      const next = searchParams.get("next");
      const safeNext =
        next && next.startsWith("/") && !next.startsWith("//") ? next : "/notifications/new";
      router.replace(safeNext);
      router.refresh();
    } catch {
      setError("Could not verify OTP.");
    } finally {
      setBusy(false);
    }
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
        Enter the 6-digit code.
      </p>

      <SetupNotice setup={setup} />

      <section className="card" style={{ marginTop: "1.4rem" }}>
        <button
          className="btn btn-primary"
          type="button"
          onClick={requestOtp}
          disabled={busy || !setupLoaded || (setup !== null && !setup.ready)}
        >
          Send a new OTP
        </button>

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

        {error ? <p className="error">{error}</p> : null}
      </section>
    </main>
  );
}
