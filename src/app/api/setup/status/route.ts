import { NextResponse } from "next/server";
import {
  getMissingSetupVars,
  getSupabaseConfig,
  isNotificationWebhookConfigured,
  isOtpWebhookConfigured,
} from "@/lib/env";
import { ensureSchema } from "@/lib/migrate";
import { getSupabase, getSupabasePublic } from "@/lib/supabase";

function isInvalidApiKey(message: string | undefined, status?: number): boolean {
  return status === 401 || (message ?? "").toLowerCase().includes("invalid api key");
}

export async function GET() {
  const missing = getMissingSetupVars();
  let databaseReachable: boolean | null = null;
  let tablesReady: boolean | null = null;
  let publishableKeyAccepted: boolean | null = null;
  let schemaApplied: string[] = [];
  let detail = "";

  const supabaseConfigured =
    !missing.includes("SUPABASE_URL") &&
    !missing.includes("SUPABASE_PUBLISHABLE_KEY") &&
    !missing.includes("SUPABASE_SECRET_KEY");

  if (!missing.includes("SUPABASE_DB_URL")) {
    try {
      const result = await ensureSchema();
      schemaApplied = result.applied;
    } catch (error) {
      detail = error instanceof Error ? error.message : "Could not create or update tables.";
    }
  }

  if (supabaseConfigured) {
    try {
      getSupabaseConfig();
      const secretResult = await getSupabase().from("otp_challenges").select("id").limit(1);
      databaseReachable =
        !secretResult.error || !secretResult.error.message.toLowerCase().includes("fetch");
      tablesReady = !secretResult.error;
      if (secretResult.error) detail = secretResult.error.message;

      const publicResult = await getSupabasePublic().from("notifications").select("id").limit(1);
      publishableKeyAccepted = !isInvalidApiKey(publicResult.error?.message, publicResult.status);
      if (!publishableKeyAccepted) {
        detail = "Supabase rejected SUPABASE_PUBLISHABLE_KEY.";
      }
    } catch (error) {
      databaseReachable = false;
      tablesReady = false;
      publishableKeyAccepted = false;
      detail = error instanceof Error ? error.message : "Could not reach Supabase.";
    }
  }

  const discordReady = isOtpWebhookConfigured() && isNotificationWebhookConfigured();

  return NextResponse.json({
    ready:
      missing.length === 0 &&
      tablesReady === true &&
      publishableKeyAccepted !== false &&
      discordReady,
    missing,
    otpWebhookConfigured: isOtpWebhookConfigured(),
    notificationWebhookConfigured: isNotificationWebhookConfigured(),
    databaseReachable,
    tablesReady,
    publishableKeyAccepted,
    schemaApplied,
    detail: tablesReady && publishableKeyAccepted !== false ? "" : detail,
  });
}
