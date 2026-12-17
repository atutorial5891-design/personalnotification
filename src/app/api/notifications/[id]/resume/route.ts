import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { ensureSchema } from "@/lib/migrate";
import { resumeNotification } from "@/lib/notifications";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(_request: Request, context: RouteContext) {
  const denied = await requireApiAuth();
  if (denied) return denied;

  try {
    await ensureSchema();
    const { id } = await context.params;
    const notification = await resumeNotification(id);
    return NextResponse.json({ notification });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not resume notification.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
