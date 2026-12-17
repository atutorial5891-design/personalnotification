import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { ensureSchema } from "@/lib/migrate";
import {
  deleteNotification,
  getNotification,
  updateNotification,
} from "@/lib/notifications";
import type { NotificationInput } from "@/lib/types";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: RouteContext) {
  const denied = await requireApiAuth();
  if (denied) return denied;

  try {
    await ensureSchema();
    const { id } = await context.params;
    const notification = await getNotification(id);
    if (!notification) {
      return NextResponse.json({ error: "Notification not found." }, { status: 404 });
    }
    return NextResponse.json({ notification });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not load notification.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const denied = await requireApiAuth();
  if (denied) return denied;

  try {
    await ensureSchema();
    const { id } = await context.params;
    const input = (await request.json()) as NotificationInput;
    const result = await updateNotification(id, input);
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not update notification.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  const denied = await requireApiAuth();
  if (denied) return denied;

  try {
    await ensureSchema();
    const { id } = await context.params;
    const result = await deleteNotification(id);
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not delete notification.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
