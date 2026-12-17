import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth";
import { verifySessionToken } from "@/lib/crypto";

const PUBLIC_PATHS = [
  "/",
  "/login",
  "/api/auth/request-otp",
  "/api/auth/verify-otp",
  "/api/cron/dispatch",
  "/api/cron/sync",
  "/api/cron/stats",
  "/api/setup/status",
];

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isPublic = PUBLIC_PATHS.some((path) => {
    if (path === "/") return pathname === "/";
    return pathname === path || pathname.startsWith(`${path}/`);
  });
  let signedIn = false;
  try {
    signedIn = verifySessionToken(request.cookies.get(SESSION_COOKIE)?.value);
  } catch {
    signedIn = false;
  }

  if (pathname === "/") {
    if (signedIn) {
      return NextResponse.redirect(new URL("/notifications/new", request.url));
    }
    return NextResponse.next();
  }

  if (!signedIn && !isPublic) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Sign in with the Discord OTP first." }, { status: 401 });
    }
    const loginUrl = new URL("/", request.url);
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  if (signedIn && pathname === "/login") {
    return NextResponse.redirect(new URL("/notifications/new", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.well-known/workflow/|.*\\..*).*)",
  ],
};
