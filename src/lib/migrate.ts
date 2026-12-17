import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { normalizeDatabaseUrl } from "@/lib/db-url";

const { Client } = pg;
const MIGRATE_LOCK_ID = 872314;
const BACKUP_TABLES = [
  "otp_challenges",
  "notifications",
  "notification_deliveries",
  "notification_queue",
  "dispatcher_state",
] as const;

export type MigrationResult = {
  applied: string[];
  backups: number;
};

let migratePromise: Promise<MigrationResult> | null = null;

function getDbUrl(): string {
  const value = process.env.SUPABASE_DB_URL?.trim();
  if (!value) {
    throw new Error(
      "Missing SUPABASE_DB_URL. Add the Supabase database connection string so tables can be created.",
    );
  }
  return normalizeDatabaseUrl(value);
}

function migrationsDir(): string {
  return path.join(process.cwd(), "db", "migrations");
}

function serializeRows(rows: unknown[]): unknown[] {
  return JSON.parse(JSON.stringify(rows)) as unknown[];
}

async function tableExists(client: pg.Client, table: string): Promise<boolean> {
  const result = await client.query(
    `select 1 from information_schema.tables where table_schema = 'public' and table_name = $1`,
    [table],
  );
  return (result.rowCount ?? 0) > 0;
}

async function ensureMetaTables(client: pg.Client): Promise<void> {
  await client.query(`
    create table if not exists schema_migrations (
      version text primary key,
      applied_at timestamptz not null default now()
    );
  `);
  await client.query(`
    create table if not exists schema_backups (
      id uuid primary key default gen_random_uuid(),
      created_at timestamptz not null default now(),
      reason text not null,
      from_version text,
      to_version text,
      payload jsonb not null
    );
  `);
  await client.query("alter table schema_migrations enable row level security");
  await client.query("alter table schema_backups enable row level security");
}

async function currentVersion(client: pg.Client): Promise<string | null> {
  const result = await client.query(
    "select version from schema_migrations order by version desc limit 1",
  );
  return (result.rows[0]?.version as string | undefined) ?? null;
}

async function backupLiveData(
  client: pg.Client,
  reason: string,
  fromVersion: string | null,
  toVersion: string,
): Promise<boolean> {
  const payload: Record<string, unknown[]> = {};
  let hasRows = false;

  for (const table of BACKUP_TABLES) {
    if (!(await tableExists(client, table))) {
      payload[table] = [];
      continue;
    }
    const rows = await client.query(`select * from ${table}`);
    payload[table] = serializeRows(rows.rows);
    if (rows.rows.length > 0) hasRows = true;
  }

  if (!hasRows) return false;

  await client.query(
    `insert into schema_backups (reason, from_version, to_version, payload)
     values ($1, $2, $3, $4::jsonb)`,
    [reason, fromVersion, toVersion, JSON.stringify(payload)],
  );
  return true;
}

async function runMigrations(): Promise<MigrationResult> {
  let client: pg.Client;
  try {
    client = new Client({
      connectionString: getDbUrl(),
      ssl: { rejectUnauthorized: false },
      connectionTimeoutMillis: 15_000,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid URL";
    throw new Error(
      message === "Invalid URL"
        ? "SUPABASE_DB_URL is not a valid Postgres URI. If the database password contains #, /, ?, or other symbols, URL-encode those characters."
        : message,
    );
  }
  await client.connect();

  const applied: string[] = [];
  let backups = 0;

  try {
    await client.query("select pg_advisory_lock($1)", [MIGRATE_LOCK_ID]);
    await ensureMetaTables(client);

    const appliedRows = await client.query("select version from schema_migrations");
    const appliedVersions = new Set(appliedRows.rows.map((row) => row.version as string));
    const files = (await readdir(migrationsDir()))
      .filter((file) => file.endsWith(".sql"))
      .sort();

    for (const file of files) {
      const version = file.replace(/\.sql$/, "");
      if (appliedVersions.has(version)) continue;

      const fromVersion = await currentVersion(client);
      await client.query("begin");
      try {
        const saved = await backupLiveData(
          client,
          `before:${version}`,
          fromVersion,
          version,
        );
        if (saved) backups += 1;

        const sql = await readFile(path.join(migrationsDir(), file), "utf8");
        await client.query(sql);
        await client.query(
          "insert into schema_migrations (version) values ($1) on conflict (version) do nothing",
          [version],
        );
        await client.query("commit");
        applied.push(version);
        appliedVersions.add(version);
      } catch (error) {
        await client.query("rollback");
        throw error;
      }
    }

    if (!(await tableExists(client, "otp_challenges"))) {
      throw new Error(
        "Database tables are missing. Check SUPABASE_DB_URL and reload so the app can create them.",
      );
    }

    await client.query("notify pgrst, 'reload schema'");
    return { applied, backups };
  } finally {
    try {
      await client.query("select pg_advisory_unlock($1)", [MIGRATE_LOCK_ID]);
    } catch {
      // Connection may already be closed after a failed migrate.
    }
    await client.end();
  }
}

export async function ensureSchema(): Promise<MigrationResult> {
  if (!migratePromise) {
    migratePromise = runMigrations().finally(() => {
      migratePromise = null;
    });
  }
  return migratePromise;
}
