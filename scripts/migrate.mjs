import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { normalizeDatabaseUrl } from "./db-url.mjs";

const { Client } = pg;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const migrationsDir = path.join(root, "db", "migrations");
const BACKUP_TABLES = [
  "otp_challenges",
  "notifications",
  "notification_deliveries",
  "notification_queue",
  "dispatcher_state",
];

function loadEnvFile(filePath) {
  return readFile(filePath, "utf8")
    .then((text) => {
      for (const line of text.split("\n")) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const index = trimmed.indexOf("=");
        if (index === -1) continue;
        const key = trimmed.slice(0, index).trim();
        const value = trimmed.slice(index + 1).trim().replace(/^['"]|['"]$/g, "");
        if (!process.env[key]) process.env[key] = value;
      }
    })
    .catch(() => undefined);
}

async function tableExists(client, table) {
  const result = await client.query(
    `select 1 from information_schema.tables where table_schema = 'public' and table_name = $1`,
    [table],
  );
  return (result.rowCount ?? 0) > 0;
}

async function backupLiveData(client, reason, fromVersion, toVersion) {
  const payload = {};
  let hasRows = false;
  for (const table of BACKUP_TABLES) {
    if (!(await tableExists(client, table))) {
      payload[table] = [];
      continue;
    }
    const rows = await client.query(`select * from ${table}`);
    payload[table] = rows.rows;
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

async function main() {
  await loadEnvFile(path.join(root, ".env.local"));
  await loadEnvFile(path.join(root, ".env"));

  const connectionString = process.env.SUPABASE_DB_URL;
  if (!connectionString) {
    throw new Error("Set SUPABASE_DB_URL in .env.local before running db:migrate.");
  }

  const client = new Client({
    connectionString: normalizeDatabaseUrl(connectionString),
    ssl: { rejectUnauthorized: false },
  });
  await client.connect();

  try {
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

    const applied = await client.query("select version from schema_migrations");
    const appliedVersions = new Set(applied.rows.map((row) => row.version));
    const files = (await readdir(migrationsDir))
      .filter((file) => file.endsWith(".sql"))
      .sort();

    let ran = 0;
    for (const file of files) {
      const version = file.replace(/\.sql$/, "");
      if (appliedVersions.has(version)) {
        console.log(`skip  ${file}`);
        continue;
      }

      const current = await client.query(
        "select version from schema_migrations order by version desc limit 1",
      );
      const fromVersion = current.rows[0]?.version ?? null;
      console.log(`apply ${file}`);
      await client.query("begin");
      try {
        const saved = await backupLiveData(client, `before:${version}`, fromVersion, version);
        if (saved) console.log(`backup before ${file}`);
        const sql = await readFile(path.join(migrationsDir, file), "utf8");
        await client.query(sql);
        await client.query(
          "insert into schema_migrations (version) values ($1) on conflict (version) do nothing",
          [version],
        );
        await client.query("commit");
        ran += 1;
      } catch (error) {
        await client.query("rollback");
        throw error;
      }
    }

    await client.query("notify pgrst, 'reload schema'");
    console.log(ran === 0 ? "Database is already up to date." : `Applied ${ran} migration(s).`);
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
