import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { ensureSchema } from "@/lib/migrate";
import { pauseNotification } from "@/lib/notifications";
import type { PauseDuration } from "@/lib/types";

type RouteContext = { params: Promise<{ id: string }> };

const DURATIONS: PauseDuration[] = ["1h", "tomorrow", "1d", "1w", "until_resume"];

export async function POST(request: Request, context: RouteContext) {
  const denied = await requireApiAuth();
  if (denied) return denied;

  try {
    await ensureSchema();
    const { id } = await context.params;
    const body = (await request.json()) as { duration?: PauseDuration };
    if (!body.duration || !DURATIONS.includes(body.duration)) {
      return NextResponse.json({ error: "Choose how long to pause this reminder." }, { status: 400 });
    }
    const notification = await pauseNotification(id, body.duration);
    return NextResponse.json({ notification });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not pause notification.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
