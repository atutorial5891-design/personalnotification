import { NextResponse } from "next/server";
import {
  getMissingSetupVars,
  getSupabaseConfig,
  isNotificationWebhookConfigured,
  isOtpWebhookConfigured,
} from "@/lib/env";
import { friendlySetupError } from "@/lib/errors";
import { ensureSchema } from "@/lib/migrate";
import { getSupabase, getSupabasePublic } from "@/lib/supabase";

function isInvalidApiKey(message: string | undefined): boolean {
  return (message ?? "").toLowerCase().includes("invalid api key");
}

function isPublishableKeyAccepted(message: string | undefined, status?: number): boolean {
  if (!message && (status === undefined || status < 400)) return true;
  if (isInvalidApiKey(message)) return false;
  const lower = (message ?? "").toLowerCase();
  // A valid publishable key can still be blocked by missing grants or RLS.
  if (status === 401 && lower.includes("permission denied")) return true;
  if (lower.includes("permission denied")) return true;
  if (lower.includes("schema cache") || lower.includes("could not find the table")) return true;
  return status !== 401;
}

function isSchemaCacheMiss(message: string | undefined): boolean {
  const lower = (message ?? "").toLowerCase();
  return lower.includes("schema cache") || lower.includes("could not find the table");
}

async function readOtpTable() {
  return getSupabase().from("otp_challenges").select("id").limit(1);
}

export async function GET() {
  const missing = getMissingSetupVars();
  let databaseReachable: boolean | null = null;
  let tablesReady: boolean | null = null;
  let publishableKeyAccepted: boolean | null = null;
  let schemaApplied: string[] = [];
  let schemaError = "";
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
      schemaError = friendlySetupError(error, "Could not create or update tables.");
      detail = schemaError;
    }
  }

  if (supabaseConfigured) {
    try {
      getSupabaseConfig();
      let secretResult = await readOtpTable();
      if (!schemaError) {
        for (
          let attempt = 0;
          attempt < 4 && isSchemaCacheMiss(secretResult.error?.message);
          attempt += 1
        ) {
          await new Promise((resolve) => setTimeout(resolve, 250));
          secretResult = await readOtpTable();
        }
      }
      databaseReachable =
        !secretResult.error || !secretResult.error.message.toLowerCase().includes("fetch");
      tablesReady = !secretResult.error;
      if (secretResult.error) {
        detail = schemaError || friendlySetupError(secretResult.error, secretResult.error.message);
      }

      const publicResult = await getSupabasePublic().from("notifications").select("id").limit(1);
      publishableKeyAccepted = publicResult.error
        ? isPublishableKeyAccepted(publicResult.error.message, publicResult.status)
        : true;
      if (!publishableKeyAccepted) {
        detail = "Supabase rejected SUPABASE_PUBLISHABLE_KEY.";
      }
    } catch (error) {
      databaseReachable = false;
      tablesReady = false;
      publishableKeyAccepted = false;
      detail = schemaError || friendlySetupError(error, "Could not reach Supabase.");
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
