"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { SetupNotice, useSetupStatus } from "@/components/SetupNotice";
import { loginPath, readJsonError } from "@/lib/login-flow";

export function Landing() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { setup, loaded: setupLoaded } = useSetupStatus();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function login() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/request-otp", { method: "POST" });
      if (response.ok || response.status === 429) {
        router.push(loginPath(searchParams.get("next")));
        return;
      }
      setError(await readJsonError(response, "Could not send OTP."));
    } catch {
      setError("Could not send OTP.");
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
        Sign in with a 6-digit code.
      </p>

      <SetupNotice setup={setup} />

      <section className="card" style={{ marginTop: "1.4rem" }}>
        <button
          className="btn btn-primary"
          type="button"
          onClick={login}
          disabled={busy || !setupLoaded || (setup !== null && !setup.ready)}
        >
          {busy ? "Sending code..." : "Login"}
        </button>
        {error ? <p className="error">{error}</p> : null}
      </section>
    </main>
  );
}
