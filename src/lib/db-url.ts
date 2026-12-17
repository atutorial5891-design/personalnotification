const POSTGRES_URL_PREFIX = /^postgres(?:ql)?:\/\//i;

function stripWrappingQuotes(value: string): string {
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1).trim();
  }
  return value;
}

function canParseUrl(value: string): boolean {
  try {
    new URL(value);
    return true;
  } catch {
    try {
      new URL(value, "postgres://base");
      return true;
    } catch {
      return false;
    }
  }
}

function encodePassword(user: string, password: string): string {
  let decoded = password;
  try {
    decoded = decodeURIComponent(password);
  } catch {
    decoded = password;
  }
  return `${user}:${encodeURIComponent(decoded)}`;
}

function encodePostgresPassword(value: string): string | null {
  const protocolMatch = value.match(POSTGRES_URL_PREFIX);
  if (!protocolMatch) return null;

  const protocol = protocolMatch[0];
  const rest = value.slice(protocol.length);
  const at = rest.lastIndexOf("@");
  if (at === -1) return null;

  const userinfo = rest.slice(0, at);
  const hostAndDb = rest.slice(at + 1);
  const colon = userinfo.indexOf(":");
  if (colon === -1) return value;

  const user = userinfo.slice(0, colon);
  const password = userinfo.slice(colon + 1);
  return `${protocol}${encodePassword(user, password)}@${hostAndDb}`;
}

export function normalizeDatabaseUrl(raw: string): string {
  let value = stripWrappingQuotes(raw.trim());
  if (value.toUpperCase().startsWith("SUPABASE_DB_URL=")) {
    value = stripWrappingQuotes(value.slice("SUPABASE_DB_URL=".length).trim());
  }

  if (!POSTGRES_URL_PREFIX.test(value)) {
    throw new Error(
      "SUPABASE_DB_URL must be the Postgres URI from Supabase, starting with postgresql://.",
    );
  }

  if (canParseUrl(value)) return value;

  const encoded = encodePostgresPassword(value);
  if (encoded && canParseUrl(encoded)) return encoded;

  throw new Error(
    "SUPABASE_DB_URL is not a valid Postgres URI. If the database password contains #, /, ?, or other symbols, URL-encode those characters.",
  );
}
