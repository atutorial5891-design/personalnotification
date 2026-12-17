export function loginPath(next: string | null) {
  const params = new URLSearchParams();
  if (next && next.startsWith("/") && !next.startsWith("//")) {
    params.set("next", next);
  }
  const query = params.toString();
  return query ? `/login?${query}` : "/login";
}

export function publicLoginError(message: string | undefined, fallback: string) {
  const text = message || fallback;
  return /discord webhook|check discord|discord otp|webhook url/i.test(text) ? fallback : text;
}

export async function readJsonError(response: Response, fallback: string) {
  try {
    const data = (await response.json()) as { error?: string };
    return publicLoginError(data.error, fallback);
  } catch {
    return fallback;
  }
}

export function setupDisplayName(name: string) {
  if (name === "DISCORD_OTP_WEBHOOK_URL") return "login webhook";
  if (name === "DISCORD_NOTIFICATION_WEBHOOK_URL") return "notification webhook";
  return name;
}
