import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_REPO_ROOT = path.resolve(__dirname, "../../..");

export interface ApiConfig {
  port: number;
  host: string;
  trustProxy: boolean;
  corsOrigin: string;
  solverBin: string;
  pythonBin: string;
  ortoolsScript: string;
  dataRoot: string;
  sqlitePath: string;
  tempDir: string;
  maxConcurrentJobs: number;
  maxQueueDepth: number;
  maxN: number;
  maxTimeLimitSec: number;
  adminApiKey: string | null;
  adminMaxTimeLimitSec: number;
  maxStoredJobs: number;
  bodyLimitBytes: number;
  rateLimitMax: number;
  rateLimitWindowMs: number;
  solveRateLimitMax: number;
  solveRateLimitWindowMs: number;
  geoRateLimitMax: number;
  osrmBaseUrl: string;
  osrmTimeoutMs: number;
  allowGuestSolve: boolean;
  sessionTtlDays: number;
  cookieSecure: boolean;
  cookieSecret: string;
  webBaseUrl: string;
  googleClientId: string | null;
  googleClientSecret: string | null;
  googleRedirectUri: string | null;
  adminSeedEmail: string | null;
  adminSeedPassword: string | null;
  authRateLimitMax: number;
  devReturnAuthTokens: boolean;
  resendApiKey: string | null;
  mailFrom: string;
  billingWebhookSecret: string | null;
  vietqrBankId: string | null;
  vietqrAccountNo: string | null;
  vietqrAccountName: string | null;
  allowSelfServePlanSwitch: boolean;
  nominatimBaseUrl: string;
  nominatimTimeoutMs: number;
}

function parseIntEnv(key: string, fallback: number): number {
  const raw = process.env[key];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseFloatEnv(key: string, fallback: number): number {
  const raw = process.env[key];
  if (!raw) return fallback;
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseBoolEnv(key: string, fallback: boolean): boolean {
  const raw = process.env[key];
  if (!raw) return fallback;
  const normalized = raw.trim().toLowerCase();
  if (normalized === "true" || normalized === "1" || normalized === "yes") return true;
  if (normalized === "false" || normalized === "0" || normalized === "no") return false;
  return fallback;
}

function resolvePersistentDevSecret(sqlitePath: string): string {
  if (sqlitePath === ":memory:") {
    return crypto.randomBytes(32).toString("hex");
  }
  const secretPath = path.join(path.dirname(sqlitePath), ".tsptw-dev-secret");
  try {
    if (fs.existsSync(secretPath)) {
      const existing = fs.readFileSync(secretPath, "utf8").trim();
      if (existing.length >= 32) {
        return existing;
      }
    }
    fs.mkdirSync(path.dirname(secretPath), { recursive: true });
    const generated = crypto.randomBytes(32).toString("hex");
    fs.writeFileSync(secretPath, `${generated}\n`, { mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString("hex");
  }
}

export function loadApiConfig(overrides: Partial<ApiConfig> = {}): ApiConfig {
  const defaultConcurrency =
    process.env.NODE_ENV === "production"
      ? 1
      : Math.max(1, Math.min(2, os.cpus().length - 1));
  const defaultPythonBin = fs.existsSync(path.join(DEFAULT_REPO_ROOT, ".venv", "bin", "python"))
    ? path.join(DEFAULT_REPO_ROOT, ".venv", "bin", "python")
    : "python3";
  const rawAdminKey = process.env.ADMIN_API_KEY?.trim();
  const rawGoogleClientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const rawGoogleClientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  const rawGoogleRedirectUri = process.env.GOOGLE_REDIRECT_URI?.trim();
  const rawAdminSeedEmail = process.env.ADMIN_SEED_EMAIL?.trim().toLowerCase();
  const rawAdminSeedPassword = process.env.ADMIN_SEED_PASSWORD;
  const rawCookieSecret = process.env.COOKIE_SECRET?.trim();
  const defaultWebBaseUrl = process.env.NODE_ENV === "production" ? "" : "http://localhost:3000";
  const rawWebBaseUrl = (process.env.WEB_BASE_URL ?? defaultWebBaseUrl).trim().replace(/\/+$/, "");
  const rawResendApiKey = process.env.RESEND_API_KEY?.trim();
  const rawMailFrom = process.env.MAIL_FROM?.trim();
  const rawBillingWebhookSecret = process.env.BILLING_WEBHOOK_SECRET?.trim();
  const rawVietqrBankId = process.env.VIETQR_BANK_ID?.trim();
  const rawVietqrAccountNo = process.env.VIETQR_ACCOUNT_NO?.trim();
  const rawVietqrAccountName = process.env.VIETQR_ACCOUNT_NAME?.trim();

  return {
    port: parseIntEnv("PORT", 4000),
    host: process.env.HOST ?? "0.0.0.0",
    trustProxy: parseBoolEnv("TRUST_PROXY", true),
    corsOrigin: process.env.CORS_ORIGIN ?? "*",
    solverBin: process.env.SOLVER_BIN ?? path.join(DEFAULT_REPO_ROOT, "build", "tsptw"),
    pythonBin: process.env.PYTHON_BIN ?? defaultPythonBin,
    ortoolsScript:
      process.env.ORTOOLS_SOLVER_SCRIPT ??
      path.join(DEFAULT_REPO_ROOT, "scripts", "ortools_stream_solver.py"),
    dataRoot: process.env.DATA_ROOT ?? path.join(DEFAULT_REPO_ROOT, "data"),
    sqlitePath: process.env.SQLITE_PATH ?? path.join(DEFAULT_REPO_ROOT, "data", "tsptw_platform.sqlite"),
    tempDir: process.env.TEMP_DIR ?? os.tmpdir(),
    maxConcurrentJobs: parseIntEnv("MAX_CONCURRENT_JOBS", defaultConcurrency),
    maxQueueDepth: parseIntEnv("MAX_QUEUE_DEPTH", 8),
    maxN: parseIntEnv("MAX_N", 1000),
    maxTimeLimitSec: parseFloatEnv("MAX_TIME_LIMIT_SEC", 60),
    adminApiKey: rawAdminKey && rawAdminKey.length > 0 ? rawAdminKey : null,
    adminMaxTimeLimitSec: parseFloatEnv("ADMIN_MAX_TIME_LIMIT_SEC", 60),
    maxStoredJobs: parseIntEnv("MAX_STORED_JOBS", 200),
    bodyLimitBytes: parseIntEnv("BODY_LIMIT_BYTES", 16 * 1024 * 1024),
    rateLimitMax: parseIntEnv("RATE_LIMIT_MAX", 120),
    rateLimitWindowMs: parseIntEnv("RATE_LIMIT_WINDOW_MS", 60_000),
    solveRateLimitMax: parseIntEnv("SOLVE_RATE_LIMIT_MAX", 6),
    solveRateLimitWindowMs: parseIntEnv("SOLVE_RATE_LIMIT_WINDOW_MS", 60_000),
    geoRateLimitMax: parseIntEnv("GEO_RATE_LIMIT_MAX", 30),
    osrmBaseUrl: (process.env.OSRM_BASE_URL ?? "https://router.project-osrm.org").replace(/\/+$/, ""),
    osrmTimeoutMs: parseIntEnv("OSRM_TIMEOUT_MS", 12000),
    allowGuestSolve: parseBoolEnv("ALLOW_GUEST_SOLVE", true),
    sessionTtlDays: parseIntEnv("SESSION_TTL_DAYS", 14),
    cookieSecure: parseBoolEnv("COOKIE_SECURE", process.env.NODE_ENV === "production"),
    cookieSecret:
      rawCookieSecret && rawCookieSecret.length > 0
        ? rawCookieSecret
        : resolvePersistentDevSecret(
            overrides.sqlitePath ??
              process.env.SQLITE_PATH ??
              path.join(DEFAULT_REPO_ROOT, "data", "tsptw_platform.sqlite"),
          ),
    webBaseUrl: rawWebBaseUrl,
    googleClientId: rawGoogleClientId && rawGoogleClientId.length > 0 ? rawGoogleClientId : null,
    googleClientSecret:
      rawGoogleClientSecret && rawGoogleClientSecret.length > 0 ? rawGoogleClientSecret : null,
    googleRedirectUri:
      rawGoogleRedirectUri && rawGoogleRedirectUri.length > 0 ? rawGoogleRedirectUri : null,
    adminSeedEmail: rawAdminSeedEmail && rawAdminSeedEmail.length > 0 ? rawAdminSeedEmail : null,
    adminSeedPassword:
      rawAdminSeedPassword && rawAdminSeedPassword.length > 0 ? rawAdminSeedPassword : null,
    authRateLimitMax: parseIntEnv("AUTH_RATE_LIMIT_MAX", 10),
    devReturnAuthTokens: parseBoolEnv(
      "DEV_RETURN_AUTH_TOKENS",
      process.env.NODE_ENV !== "production",
    ),
    resendApiKey: rawResendApiKey && rawResendApiKey.length > 0 ? rawResendApiKey : null,
    mailFrom:
      rawMailFrom && rawMailFrom.length > 0
        ? rawMailFrom
        : "TSPTW Studio <no-reply@tsptw.studio>",
    billingWebhookSecret:
      rawBillingWebhookSecret && rawBillingWebhookSecret.length > 0
        ? rawBillingWebhookSecret
        : null,
    vietqrBankId: rawVietqrBankId && rawVietqrBankId.length > 0 ? rawVietqrBankId : null,
    vietqrAccountNo:
      rawVietqrAccountNo && rawVietqrAccountNo.length > 0 ? rawVietqrAccountNo : null,
    vietqrAccountName:
      rawVietqrAccountName && rawVietqrAccountName.length > 0 ? rawVietqrAccountName : null,
    allowSelfServePlanSwitch: parseBoolEnv("ALLOW_SELF_SERVE_PLAN_SWITCH", true),
    nominatimBaseUrl: (
      process.env.NOMINATIM_BASE_URL ?? "https://nominatim.openstreetmap.org"
    ).replace(/\/+$/, ""),
    nominatimTimeoutMs: parseIntEnv("NOMINATIM_TIMEOUT_MS", 6000),
    ...overrides,
  };
}
