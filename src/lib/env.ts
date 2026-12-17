const DISCORD_WEBHOOK_PATTERN =
  /^https:\/\/(?:(?:canary|ptb)\.)?(?:discord\.com|discordapp\.com)\/api(?:\/v\d+)?\/webhooks\/\d+\/[\w-]+\/?(?:\?.*)?$/;

function read(name: string): string {
  return process.env[name]?.trim() ?? "";
}

function required(name: string): string {
  const value = read(name);
  if (!value) {
    throw new Error(
      `Missing ${name}. Copy .env.example to .env.local and add the Vercel configuration values.`,
    );
  }
  return value;
}

function readWebhook(name: "DISCORD_OTP_WEBHOOK_URL" | "DISCORD_NOTIFICATION_WEBHOOK_URL"): string {
  const value = required(name);
  if (!DISCORD_WEBHOOK_PATTERN.test(value)) {
    throw new Error(
      `${name} must be a Discord webhook URL, starting with https://discord.com/api/webhooks/`,
    );
  }
  return value.replace(/\?.*$/, "").replace(/\/$/, "");
}

export function getSupabaseUrl(): string {
  return required("SUPABASE_URL");
}

export function getSupabasePublishableKey(): string {
  return required("SUPABASE_PUBLISHABLE_KEY");
}

export function getSupabaseSecretKey(): string {
  return required("SUPABASE_SECRET_KEY");
}

export function getSessionSecret(): string {
  return required("SESSION_SECRET");
}

export function getOtpWebhookUrl(): string {
  return readWebhook("DISCORD_OTP_WEBHOOK_URL");
}

export function getNotificationWebhookUrl(): string {
  return readWebhook("DISCORD_NOTIFICATION_WEBHOOK_URL");
}

export function getSupabaseConfig() {
  return {
    supabaseUrl: getSupabaseUrl(),
    supabasePublishableKey: getSupabasePublishableKey(),
    supabaseSecretKey: getSupabaseSecretKey(),
  };
}

export function getCronSecret(): string {
  return required("CRON_SECRET");
}

export const REQUIRED_SETUP_VARS = [
  "SUPABASE_URL",
  "SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_SECRET_KEY",
  "SUPABASE_DB_URL",
  "DISCORD_OTP_WEBHOOK_URL",
  "DISCORD_NOTIFICATION_WEBHOOK_URL",
  "SESSION_SECRET",
  "CRON_SECRET",
] as const;

export function getMissingSetupVars(): string[] {
  return REQUIRED_SETUP_VARS.filter((name) => !read(name));
}

function isWebhookConfigured(
  getter: () => string,
): boolean {
  try {
    getter();
    return true;
  } catch {
    return false;
  }
}

export function isOtpWebhookConfigured(): boolean {
  return isWebhookConfigured(getOtpWebhookUrl);
}

export function isNotificationWebhookConfigured(): boolean {
  return isWebhookConfigured(getNotificationWebhookUrl);
}
