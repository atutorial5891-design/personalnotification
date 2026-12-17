import { getNotificationWebhookUrl, getOtpWebhookUrl } from "@/lib/env";

type DiscordChannel = "otp" | "notification";

async function postDiscordMessage(channel: DiscordChannel, content: string): Promise<void> {
  const webhookUrl = channel === "otp" ? getOtpWebhookUrl() : getNotificationWebhookUrl();
  const response = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      username: channel === "otp" ? "Personal Notification Login" : "Personal Notification",
      content: content.slice(0, 1900),
      allowed_mentions: { parse: [] },
    }),
  });

  if (!response.ok) {
    const envName =
      channel === "otp" ? "DISCORD_OTP_WEBHOOK_URL" : "DISCORD_NOTIFICATION_WEBHOOK_URL";
    throw new Error(`Discord webhook failed with status ${response.status}. Check ${envName}.`);
  }
}

export async function sendOtpDiscordMessage(content: string): Promise<void> {
  await postDiscordMessage("otp", content);
}

export async function sendNotificationDiscordMessage(content: string): Promise<void> {
  await postDiscordMessage("notification", content);
}

export async function trySendOtpDiscordMessage(content: string): Promise<string | null> {
  try {
    await sendOtpDiscordMessage(content);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : "Discord OTP notification failed.";
  }
}

export async function trySendNotificationDiscordMessage(
  content: string,
): Promise<string | null> {
  try {
    await sendNotificationDiscordMessage(content);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : "Discord notification failed.";
  }
}

export function formatWhen(iso: string, timeZone = "Asia/Kolkata"): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}
