import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { normalizeDatabaseUrl } from "./db-url.mjs";

const { Client } = pg;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TABLES = [
  "notification_queue",
  "notification_deliveries",
  "notifications",
  "otp_challenges",
  "dispatcher_state",
];
const INSERT_ORDER = [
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

async function tableColumns(client, table) {
  const result = await client.query(
    `select column_name from information_schema.columns where table_schema = 'public' and table_name = $1`,
    [table],
  );
  return new Set(result.rows.map((row) => row.column_name));
}

async function insertRows(client, table, rows) {
  const allowed = await tableColumns(client, table);
  for (const row of rows) {
    const columns = Object.keys(row).filter((column) => allowed.has(column));
    if (columns.length === 0) continue;
    const values = columns.map((column) => row[column]);
    const placeholders = columns.map((_, index) => `$${index + 1}`);
    await client.query(
      `insert into ${table} (${columns.join(", ")}) values (${placeholders.join(", ")})`,
      values,
    );
  }
}

async function main() {
  await loadEnvFile(path.join(root, ".env.local"));
  if (process.env.CONFIRM_RESTORE !== "yes") {
    throw new Error("Restore replaces current table data. Re-run with CONFIRM_RESTORE=yes.");
  }

  const connectionString = process.env.SUPABASE_DB_URL;
  if (!connectionString) {
    throw new Error("Set SUPABASE_DB_URL in .env.local before running db:restore.");
  }

  const client = new Client({
    connectionString: normalizeDatabaseUrl(connectionString),
    ssl: { rejectUnauthorized: false },
  });
  await client.connect();

  try {
    const backupId = process.env.BACKUP_ID;
    const backup = backupId
      ? await client.query("select * from schema_backups where id = $1", [backupId])
      : await client.query("select * from schema_backups order by created_at desc limit 1");

    if (!backup.rows[0]) throw new Error("No backup found in schema_backups.");

    const payload = backup.rows[0].payload;
    await client.query("begin");
    try {
      for (const table of TABLES) {
        await client.query(`delete from ${table}`);
      }
      for (const table of INSERT_ORDER) {
        await insertRows(client, table, payload[table] ?? []);
      }
      await client.query("commit");
    } catch (error) {
      await client.query("rollback");
      throw error;
    }

    console.log(`Restored backup ${backup.rows[0].id} from ${backup.rows[0].created_at}.`);
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
