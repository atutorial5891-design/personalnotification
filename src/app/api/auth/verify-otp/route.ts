import { NextResponse } from "next/server";
import { createSessionCookie } from "@/lib/auth";
import { hashValue, safeEqual } from "@/lib/crypto";
import { trySendOtpDiscordMessage } from "@/lib/discord";
import { friendlySetupError } from "@/lib/errors";
import { ensureSchema } from "@/lib/migrate";
import { getSupabase } from "@/lib/supabase";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { code?: string };
    const code = body.code?.trim() ?? "";
    if (!/^\d{6}$/.test(code)) {
      return NextResponse.json({ error: "Enter the 6-digit OTP." }, { status: 400 });
    }

    await ensureSchema();
    const supabase = getSupabase();
    const latest = await supabase
      .from("otp_challenges")
      .select("*")
      .is("consumed_at", null)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (latest.error) throw new Error(latest.error.message);
    const challenge = latest.data;
    if (!challenge) {
      return NextResponse.json({ error: "Request a new OTP first." }, { status: 400 });
    }
    if (new Date(challenge.expires_at).getTime() < Date.now()) {
      return NextResponse.json({ error: "That OTP has expired. Request a new one." }, { status: 400 });
    }
    if (challenge.attempts >= 5) {
      return NextResponse.json({ error: "Too many attempts. Request a new OTP." }, { status: 429 });
    }

    const matches = safeEqual(challenge.code_hash, hashValue(code));
    if (!matches) {
      await supabase
        .from("otp_challenges")
        .update({ attempts: challenge.attempts + 1 })
        .eq("id", challenge.id);
      return NextResponse.json({ error: "That OTP is not correct." }, { status: 401 });
    }

    await supabase
      .from("otp_challenges")
      .update({ consumed_at: new Date().toISOString() })
      .eq("id", challenge.id);

    await trySendOtpDiscordMessage("**Dashboard unlocked** with a valid OTP.");

    const session = createSessionCookie();
    const response = NextResponse.json({ ok: true });
    response.cookies.set(session.name, session.value, session.options);
    return response;
  } catch (error) {
    return NextResponse.json(
      { error: friendlySetupError(error, "Could not verify OTP.") },
      { status: 500 },
    );
  }
}
