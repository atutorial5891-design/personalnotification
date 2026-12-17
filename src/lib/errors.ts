export function friendlySetupError(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message : fallback;
  const lower = message.toLowerCase();

  if (
    lower.includes("does not exist") ||
    lower.includes("schema cache") ||
    lower.includes("could not find the table")
  ) {
    return "Database tables are missing. Add SUPABASE_DB_URL so the app can create them on first run.";
  }

  if (lower.includes("invalid api key") || lower.includes("jwt")) {
    return "Supabase rejected the API key. Check SUPABASE_SECRET_KEY.";
  }

  return message;
}
