import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { ensureSchema } from "@/lib/migrate";
import { createNotification, listNotifications } from "@/lib/notifications";
import type { NotificationInput } from "@/lib/types";

export async function GET() {
  const denied = await requireApiAuth();
  if (denied) return denied;

  try {
    await ensureSchema();
    const notifications = await listNotifications();
    return NextResponse.json({ notifications });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not load notifications.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const denied = await requireApiAuth();
  if (denied) return denied;

  try {
    await ensureSchema();
    const input = (await request.json()) as NotificationInput;
    const result = await createNotification(input);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not save notification.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
