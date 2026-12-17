import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/cron";
import { trySendNotificationDiscordMessage } from "@/lib/discord";
import { collectDailyStats, formatDailyStatsMessage } from "@/lib/stats";

export const maxDuration = 60;

async function handle(request: Request) {
  if (!isCronAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const stats = await collectDailyStats();
    const discordError = await trySendNotificationDiscordMessage(formatDailyStatsMessage(stats));
    if (discordError) {
      console.error(discordError);
      return NextResponse.json({ error: discordError, stats }, { status: 500 });
    }
    return NextResponse.json({ ok: true, stats });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Daily stats failed.";
    console.error(message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function GET(request: Request) {
  return handle(request);
}

export async function POST(request: Request) {
  return handle(request);
}
