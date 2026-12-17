import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { signSession, verifySessionToken } from "@/lib/crypto";

export const SESSION_COOKIE = "pn_session";
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;

export async function isAuthenticated(): Promise<boolean> {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE)?.value);
}

export function createSessionCookie(): {
  name: string;
  value: string;
  options: {
    httpOnly: boolean;
    sameSite: "lax";
    secure: boolean;
    path: string;
    maxAge: number;
  };
} {
  return {
    name: SESSION_COOKIE,
    value: signSession(Date.now() + SESSION_MS),
    options: {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: SESSION_MS / 1000,
    },
  };
}

export function unauthorized() {
  return NextResponse.json({ error: "Sign in with the Discord OTP first." }, { status: 401 });
}

export async function requireApiAuth(): Promise<NextResponse | null> {
  if (await isAuthenticated()) return null;
  return unauthorized();
}
