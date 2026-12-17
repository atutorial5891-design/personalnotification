import { NextResponse } from "next/server";
import { generateOtp, hashValue } from "@/lib/crypto";
import { sendOtpDiscordMessage } from "@/lib/discord";
import { getOtpWebhookUrl, getSessionSecret } from "@/lib/env";
import { friendlySetupError } from "@/lib/errors";
import { ensureSchema } from "@/lib/migrate";
import { getSupabase } from "@/lib/supabase";

export async function POST() {
  try {
    getSessionSecret();
    getOtpWebhookUrl();
    await ensureSchema();
    const supabase = getSupabase();
    const recent = await supabase
      .from("otp_challenges")
      .select("created_at")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (recent.error) throw new Error(recent.error.message);

    if (recent.data?.created_at) {
      const age = Date.now() - new Date(recent.data.created_at).getTime();
      if (age < 30_000) {
        return NextResponse.json(
          { error: "Wait a few seconds before requesting another OTP." },
          { status: 429 },
        );
      }
    }

    const code = generateOtp();
    const expiresAt = new Date(Date.now() + 5 * 60_000).toISOString();

    await sendOtpDiscordMessage(
      `**Personal Notification login OTP**\n\`${code}\`\nExpires in 5 minutes.`,
    );

    await supabase
      .from("otp_challenges")
      .update({ consumed_at: new Date().toISOString() })
      .is("consumed_at", null);

    const inserted = await supabase.from("otp_challenges").insert({
      code_hash: hashValue(code),
      expires_at: expiresAt,
    });
    if (inserted.error) throw new Error(inserted.error.message);

    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json(
      { error: friendlySetupError(error, "Could not send OTP.") },
      { status: 500 },
    );
  }
}
