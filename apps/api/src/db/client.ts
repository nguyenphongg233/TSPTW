import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function openSqliteDatabase(sqlitePath: string): DatabaseSync {
  if (sqlitePath !== ":memory:") {
    const dir = path.dirname(sqlitePath);
    fs.mkdirSync(dir, { recursive: true });
  }
  const db = new DatabaseSync(sqlitePath);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA synchronous = NORMAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec("PRAGMA busy_timeout = 5000;");

  const schemaSql = fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8");
  db.exec(schemaSql);

  const jobColumns = db.prepare("PRAGMA table_info(jobs)").all() as Array<{ name?: unknown }>;
  const hasUserId = jobColumns.some((col) => col.name === "user_id");
  if (!hasUserId) {
    db.exec("ALTER TABLE jobs ADD COLUMN user_id TEXT NULL REFERENCES users(id) ON DELETE SET NULL;");
  }
  const hasGuestIpHash = jobColumns.some((col) => col.name === "guest_ip_hash");
  if (!hasGuestIpHash) {
    db.exec("ALTER TABLE jobs ADD COLUMN guest_ip_hash TEXT NULL;");
  }
  db.exec("CREATE INDEX IF NOT EXISTS idx_jobs_user_created ON jobs(user_id, created_at DESC);");
  db.exec("CREATE INDEX IF NOT EXISTS idx_jobs_guest_ip_created ON jobs(guest_ip_hash, created_at DESC);");

  const userColumns = db.prepare("PRAGMA table_info(users)").all() as Array<{ name?: unknown }>;
  if (!userColumns.some((col) => col.name === "email_verified_at")) {
    db.exec("ALTER TABLE users ADD COLUMN email_verified_at TEXT NULL;");
  }
  if (!userColumns.some((col) => col.name === "preferences_json")) {
    db.exec("ALTER TABLE users ADD COLUMN preferences_json TEXT NULL;");
  }
  if (!userColumns.some((col) => col.name === "failed_login_count")) {
    db.exec("ALTER TABLE users ADD COLUMN failed_login_count INTEGER NOT NULL DEFAULT 0;");
  }
  if (!userColumns.some((col) => col.name === "locked_until")) {
    db.exec("ALTER TABLE users ADD COLUMN locked_until TEXT NULL;");
  }

  const guestUsageColumns = db
    .prepare("PRAGMA table_info(guest_usage_daily)")
    .all() as Array<{ name?: unknown }>;
  if (!guestUsageColumns.some((col) => col.name === "geo_routes_count")) {
    db.exec("ALTER TABLE guest_usage_daily ADD COLUMN geo_routes_count INTEGER NOT NULL DEFAULT 0;");
  }

  const billingOrderColumns = db
    .prepare("PRAGMA table_info(billing_orders)")
    .all() as Array<{ name?: unknown }>;
  if (!billingOrderColumns.some((col) => col.name === "billing_cycle")) {
    db.exec("ALTER TABLE billing_orders ADD COLUMN billing_cycle TEXT NOT NULL DEFAULT 'monthly';");
  }

  return db;
}

export function runInTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}
