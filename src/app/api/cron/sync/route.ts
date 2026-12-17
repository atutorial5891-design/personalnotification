import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/cron";
import { dispatchDueNotifications, syncDispatchQueue } from "@/lib/dispatch";
import { ensureSchema } from "@/lib/migrate";

export const maxDuration = 60;

async function handle(request: Request) {
  if (!isCronAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    await ensureSchema();
    const sync = await syncDispatchQueue("midnight");
    const dispatch = await dispatchDueNotifications();
    return NextResponse.json({ ok: true, queued: sync.queued, cancelled: sync.cancelled, dispatch });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Sync failed.";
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
