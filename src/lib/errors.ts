export function friendlySetupError(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message : fallback;
  const lower = message.toLowerCase();

  if (
    lower.includes("invalid url") ||
    lower.includes("err_invalid_url") ||
    lower.includes("not a valid postgres uri") ||
    lower.includes("must be the postgres uri")
  ) {
    return "SUPABASE_DB_URL is not a valid Postgres URI. Copy the URI from Supabase. If the password contains #, /, ?, @, or other symbols, URL-encode those characters.";
  }

  if (lower.includes("password authentication failed")) {
    return "Supabase rejected the database password in SUPABASE_DB_URL.";
  }

  if (
    lower.includes("enetunreach") ||
    lower.includes("econnrefused") ||
    lower.includes("etimedout") ||
    lower.includes("timeout expired") ||
    lower.includes("connection terminated")
  ) {
    return "Could not reach the Supabase database. On Vercel, use the pooler URI for SUPABASE_DB_URL.";
  }

  if (
    lower.includes("does not exist") ||
    lower.includes("schema cache") ||
    lower.includes("could not find the table")
  ) {
    return "Database tables are missing. Add SUPABASE_DB_URL so the app can create them on first run.";
  }

  if (lower.includes("permission denied")) {
    return "Supabase blocked table access. Use the Secret key for SUPABASE_SECRET_KEY, then reload so the app can grant table access.";
  }

  if (lower.includes("invalid api key") || lower.includes("jwt")) {
    return "Supabase rejected the API key. Check SUPABASE_SECRET_KEY.";
  }

  return message;
}
