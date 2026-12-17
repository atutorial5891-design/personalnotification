import { NextResponse } from "next/server";
import { ensureSchema } from "@/lib/migrate";
import { dispatchDueNotifications } from "@/lib/notifications";

function isAuthorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  return request.headers.get("authorization") === `Bearer ${secret}`;
}

export async function GET(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    await ensureSchema();
    const result = await dispatchDueNotifications();
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Dispatch failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
