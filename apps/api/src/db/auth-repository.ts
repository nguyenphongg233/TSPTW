import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  PlanIdSchema,
  SolverEngineSchema,
  type AdminApiKeyItem,
  type AdminAuditLogItem,
  type AdminBillingOrderItem,
  type AdminShareItem,
  type AdminStatsResponse,
  type AdminUserItem,
  type AuthUser,
  type BillingCycle,
  type BillingOrderItem,
  type BillingOrderStatus,
  type PlanId,
  type PlanInfo,
  type RouteShareItem,
  type SavedProjectItem,
  type SecurityLogItem,
  type SolverEngine,
  type SubscriptionInfo,
  type UserRole,
  type UserStatus,
} from "@tsptw/shared";
import { runInTransaction } from "./client.js";

type DbRow = Record<string, unknown>;

function normalizeUserRole(raw: unknown): UserRole {
  if (raw === "admin") return "admin";
  if (raw === "operator") return "operator";
  return "user";
}

export interface UserRecord extends AuthUser {
  passwordHash: string | null;
  failedLoginCount: number;
  lockedUntil: string | null;
}

export interface SessionRecord {
  tokenHash: string;
  userId: string;
  expiresAt: string;
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
  lastSeenAt: string;
  revokedAt: string | null;
}

export interface ApiKeyRecord {
  id: string;
  userId: string;
  name: string;
  keyPrefix: string;
  scopes: string[];
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface OAuthAccountRecord {
  id: string;
  userId: string;
  provider: string;
  providerUserId: string;
  email: string | null;
  createdAt: string;
}

export interface MonthlyUsageRecord {
  solvesCount: number;
  cpuSecondsUsed: number;
  geoRoutesCount: number;
}

export interface CreateUserInput {
  id?: string;
  email: string;
  passwordHash: string | null;
  displayName: string;
  avatarUrl?: string | null;
  role?: UserRole;
  planId?: PlanId;
  status?: UserStatus;
}

export interface CreateSessionInput {
  tokenHash: string;
  userId: string;
  expiresAt: string;
  ip: string | null;
  userAgent: string | null;
}

export interface LinkOAuthAccountInput {
  userId: string;
  provider: string;
  providerUserId: string;
  email: string | null;
}

export interface AppendAuditLogInput {
  actorUserId: string | null;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  meta?: unknown;
  ip?: string | null;
}

export const DEFAULT_PLANS: readonly PlanInfo[] = [
  {
    id: "guest",
    name: "Guest Trial",
    monthlySolveLimit: null,
    dailySolveLimit: 5,
    maxN: 100,
    maxTimeLimitSec: 5,
    allowedSolvers: ["alns", "heuristic"],
    rateLimitPerMin: 2,
    maxApiKeys: 0,
    historyRetentionDays: 1,
    allowPdfExport: false,
    priceVndMonth: 0,
  },
  {
    id: "free",
    name: "Free",
    monthlySolveLimit: 30,
    dailySolveLimit: null,
    maxN: 200,
    maxTimeLimitSec: 10,
    allowedSolvers: ["alns", "heuristic"],
    rateLimitPerMin: 3,
    maxApiKeys: 0,
    historyRetentionDays: 7,
    allowPdfExport: true,
    priceVndMonth: 0,
  },
  {
    id: "starter",
    name: "Starter",
    monthlySolveLimit: 150,
    dailySolveLimit: null,
    maxN: 500,
    maxTimeLimitSec: 15,
    allowedSolvers: ["alns", "heuristic", "ortools_gls", "ortools_cpsat"],
    rateLimitPerMin: 6,
    maxApiKeys: 2,
    historyRetentionDays: 30,
    allowPdfExport: true,
    priceVndMonth: 49000,
  },
  {
    id: "pro",
    name: "Pro",
    monthlySolveLimit: 1000,
    dailySolveLimit: null,
    maxN: 1000,
    maxTimeLimitSec: 60,
    allowedSolvers: ["alns", "heuristic", "ortools_gls", "ortools_cpsat"],
    rateLimitPerMin: 20,
    maxApiKeys: 10,
    historyRetentionDays: 365,
    allowPdfExport: true,
    priceVndMonth: 199000,
  },
  {
    id: "enterprise",
    name: "Enterprise",
    monthlySolveLimit: null,
    dailySolveLimit: null,
    maxN: 1000,
    maxTimeLimitSec: 60,
    allowedSolvers: ["alns", "heuristic", "ortools_gls", "ortools_cpsat"],
    rateLimitPerMin: 120,
    maxApiKeys: 20,
    historyRetentionDays: 3650,
    allowPdfExport: true,
    priceVndMonth: 0,
  },
];

function mapPlanRow(row: DbRow): PlanInfo {
  let solvers: SolverEngine[] = ["alns", "heuristic"];
  try {
    const raw = JSON.parse(String(row.allowed_solvers_json));
    if (Array.isArray(raw)) {
      const parsed = raw
        .map((s) => SolverEngineSchema.safeParse(s))
        .filter((r) => r.success)
        .map((r) => r.data);
      if (parsed.length > 0) solvers = parsed;
    }
  } catch {}

  const parsedPlanId = PlanIdSchema.safeParse(String(row.id));
  return {
    id: parsedPlanId.success ? parsedPlanId.data : "free",
    name: String(row.name),
    monthlySolveLimit: row.monthly_solve_limit === null ? null : Number(row.monthly_solve_limit),
    dailySolveLimit: row.daily_solve_limit === null ? null : Number(row.daily_solve_limit),
    maxN: Number(row.max_n),
    maxTimeLimitSec: Number(row.max_time_limit_sec),
    allowedSolvers: solvers,
    rateLimitPerMin: Number(row.rate_limit_per_min),
    maxApiKeys: Number(row.max_api_keys),
    historyRetentionDays: Number(row.history_retention_days),
    allowPdfExport: Number(row.allow_pdf_export) === 1,
    priceVndMonth: Number(row.price_vnd_month),
  };
}

export class AuthRepository {
  constructor(private readonly db: DatabaseSync) {}

  seedDefaultPlans(): void {
    runInTransaction(this.db, () => {
      const stmt = this.db.prepare(
        `INSERT INTO plans (
          id, name, monthly_solve_limit, daily_solve_limit, max_n, max_time_limit_sec,
          allowed_solvers_json, rate_limit_per_min, max_api_keys, history_retention_days,
          allow_pdf_export, price_vnd_month
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          monthly_solve_limit = excluded.monthly_solve_limit,
          daily_solve_limit = excluded.daily_solve_limit,
          max_n = excluded.max_n,
          max_time_limit_sec = excluded.max_time_limit_sec,
          allowed_solvers_json = excluded.allowed_solvers_json,
          rate_limit_per_min = excluded.rate_limit_per_min,
          max_api_keys = excluded.max_api_keys,
          history_retention_days = excluded.history_retention_days,
          allow_pdf_export = excluded.allow_pdf_export,
          price_vnd_month = excluded.price_vnd_month`,
      );
      for (const plan of DEFAULT_PLANS) {
        stmt.run(
          plan.id,
          plan.name,
          plan.monthlySolveLimit,
          plan.dailySolveLimit,
          plan.maxN,
          plan.maxTimeLimitSec,
          JSON.stringify(plan.allowedSolvers),
          plan.rateLimitPerMin,
          plan.maxApiKeys,
          plan.historyRetentionDays,
          plan.allowPdfExport ? 1 : 0,
          plan.priceVndMonth,
        );
      }
    });
  }

  getPlanById(planId: PlanId): PlanInfo {
    const row = this.db.prepare("SELECT * FROM plans WHERE id = ?").get(planId) as DbRow | undefined;
    if (row) return mapPlanRow(row);
    const fallback = DEFAULT_PLANS.find((p) => p.id === planId) ?? DEFAULT_PLANS[1]!;
    return fallback;
  }

  listPlans(): PlanInfo[] {
    const rows = this.db.prepare("SELECT * FROM plans").all() as DbRow[];
    return rows.map(mapPlanRow);
  }

  listProvidersForUser(userId: string): string[] {
    const rows = this.db
      .prepare("SELECT provider FROM oauth_accounts WHERE user_id = ? ORDER BY created_at ASC")
      .all(userId) as DbRow[];
    return rows.map((r) => String(r.provider));
  }

  private mapUserRow(row: DbRow): UserRecord {
    const id = String(row.id);
    const passwordHash = row.password_hash === null ? null : String(row.password_hash);
    const providers = this.listProvidersForUser(id);
    const mfaRow = this.db
      .prepare("SELECT enabled FROM user_mfa WHERE user_id = ?")
      .get(id) as DbRow | undefined;
    const parsedPlan = PlanIdSchema.safeParse(String(row.plan_id));
    return {
      id,
      email: String(row.email),
      passwordHash,
      displayName: String(row.display_name),
      avatarUrl: row.avatar_url === null ? null : String(row.avatar_url),
      role: normalizeUserRole(row.role),
      planId: parsedPlan.success ? parsedPlan.data : "free",
      status: String(row.status) === "active" ? "active" : "suspended",
      hasPassword: passwordHash !== null && passwordHash.length > 0,
      providers,
      emailVerifiedAt:
        row.email_verified_at === null || row.email_verified_at === undefined
          ? null
          : String(row.email_verified_at),
      mfaEnabled: Boolean(mfaRow && Number(mfaRow.enabled) === 1),
      failedLoginCount: Number(row.failed_login_count ?? 0),
      lockedUntil:
        row.locked_until === null || row.locked_until === undefined
          ? null
          : String(row.locked_until),
      createdAt: String(row.created_at),
    };
  }

  findUserById(userId: string): UserRecord | null {
    const row = this.db.prepare("SELECT * FROM users WHERE id = ?").get(userId) as DbRow | undefined;
    return row ? this.mapUserRow(row) : null;
  }

  findUserByEmail(email: string): UserRecord | null {
    const normalized = email.trim().toLowerCase();
    const row = this.db.prepare("SELECT * FROM users WHERE email = ?").get(normalized) as
      | DbRow
      | undefined;
    return row ? this.mapUserRow(row) : null;
  }

  createUser(input: CreateUserInput): UserRecord {
    const id = input.id ?? crypto.randomUUID();
    const email = input.email.trim().toLowerCase();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO users (
          id, email, password_hash, display_name, avatar_url, role, plan_id, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        email,
        input.passwordHash,
        input.displayName.trim(),
        input.avatarUrl ?? null,
        input.role ?? "user",
        input.planId ?? "free",
        input.status ?? "active",
        now,
        now,
      );
    const created = this.findUserById(id);
    if (!created) {
      throw new Error("Failed to load newly created user");
    }
    return created;
  }

  updateUserPassword(userId: string, passwordHash: string): void {
    const now = new Date().toISOString();
    this.db
      .prepare("UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?")
      .run(passwordHash, now, userId);
  }

  setUserStatus(userId: string, status: UserStatus): void {
    const now = new Date().toISOString();
    this.db
      .prepare("UPDATE users SET status = ?, updated_at = ? WHERE id = ?")
      .run(status, now, userId);
  }

  updateUserProfileAvatar(userId: string, avatarUrl: string | null): void {
    const now = new Date().toISOString();
    this.db
      .prepare("UPDATE users SET avatar_url = COALESCE(avatar_url, ?), updated_at = ? WHERE id = ?")
      .run(avatarUrl, now, userId);
  }

  findOAuthAccount(provider: string, providerUserId: string): OAuthAccountRecord | null {
    const row = this.db
      .prepare("SELECT * FROM oauth_accounts WHERE provider = ? AND provider_user_id = ?")
      .get(provider, providerUserId) as DbRow | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      userId: String(row.user_id),
      provider: String(row.provider),
      providerUserId: String(row.provider_user_id),
      email: row.email === null ? null : String(row.email),
      createdAt: String(row.created_at),
    };
  }

  linkOAuthAccount(input: LinkOAuthAccountInput): void {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT OR IGNORE INTO oauth_accounts (id, user_id, provider, provider_user_id, email, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        crypto.randomUUID(),
        input.userId,
        input.provider,
        input.providerUserId,
        input.email ? input.email.trim().toLowerCase() : null,
        now,
      );
  }

  createSession(input: CreateSessionInput): void {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO sessions (token_hash, user_id, expires_at, ip, user_agent, created_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.tokenHash,
        input.userId,
        input.expiresAt,
        input.ip,
        input.userAgent,
        now,
        now,
      );
  }

  findValidSession(tokenHash: string): SessionRecord | null {
    const now = new Date().toISOString();
    const row = this.db
      .prepare(
        `SELECT * FROM sessions
         WHERE token_hash = ? AND revoked_at IS NULL AND expires_at > ?`,
      )
      .get(tokenHash, now) as DbRow | undefined;
    if (!row) return null;
    return {
      tokenHash: String(row.token_hash),
      userId: String(row.user_id),
      expiresAt: String(row.expires_at),
      ip: row.ip === null ? null : String(row.ip),
      userAgent: row.user_agent === null ? null : String(row.user_agent),
      createdAt: String(row.created_at),
      lastSeenAt: String(row.last_seen_at),
      revokedAt: row.revoked_at === null ? null : String(row.revoked_at),
    };
  }

  touchSession(tokenHash: string): void {
    const now = new Date().toISOString();
    this.db.prepare("UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?").run(now, tokenHash);
  }

  revokeSession(tokenHash: string): void {
    const now = new Date().toISOString();
    this.db
      .prepare("UPDATE sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL")
      .run(now, tokenHash);
  }

  revokeOtherSessions(userId: string, keepTokenHash: string | null): void {
    const now = new Date().toISOString();
    if (keepTokenHash) {
      this.db
        .prepare(
          "UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND token_hash != ? AND revoked_at IS NULL",
        )
        .run(now, userId, keepTokenHash);
    } else {
      this.db
        .prepare("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL")
        .run(now, userId);
    }
  }

  findActiveApiKeyByHash(keyHash: string): ApiKeyRecord | null {
    const now = new Date().toISOString();
    const row = this.db
      .prepare(
        `SELECT * FROM api_keys
         WHERE key_hash = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)`,
      )
      .get(keyHash, now) as DbRow | undefined;
    if (!row) return null;
    let scopes: string[] = [];
    try {
      const parsed = JSON.parse(String(row.scopes_json));
      if (Array.isArray(parsed)) {
        scopes = parsed.map((v) => String(v));
      }
    } catch {}
    return {
      id: String(row.id),
      userId: String(row.user_id),
      name: String(row.name),
      keyPrefix: String(row.key_prefix),
      scopes,
      lastUsedAt: row.last_used_at === null ? null : String(row.last_used_at),
      expiresAt: row.expires_at === null ? null : String(row.expires_at),
      revokedAt: row.revoked_at === null ? null : String(row.revoked_at),
      createdAt: String(row.created_at),
    };
  }

  touchApiKey(id: string): void {
    const now = new Date().toISOString();
    this.db.prepare("UPDATE api_keys SET last_used_at = ? WHERE id = ?").run(now, id);
  }

  getUserMonthlyUsage(userId: string, yearMonth: string): MonthlyUsageRecord {
    const row = this.db
      .prepare(
        `SELECT solves_count, cpu_seconds_used, geo_routes_count
         FROM usage_monthly WHERE user_id = ? AND year_month = ?`,
      )
      .get(userId, yearMonth) as DbRow | undefined;
    if (!row) {
      return { solvesCount: 0, cpuSecondsUsed: 0, geoRoutesCount: 0 };
    }
    return {
      solvesCount: Number(row.solves_count ?? 0),
      cpuSecondsUsed: Number(row.cpu_seconds_used ?? 0),
      geoRoutesCount: Number(row.geo_routes_count ?? 0),
    };
  }

  getGuestDailyUsage(ipHash: string, dayKey: string): number {
    const row = this.db
      .prepare("SELECT solves_count FROM guest_usage_daily WHERE ip_hash = ? AND day_key = ?")
      .get(ipHash, dayKey) as DbRow | undefined;
    return row ? Number(row.solves_count ?? 0) : 0;
  }

  incrementMonthlyUsage(
    userId: string,
    yearMonth: string,
    delta: { solves?: number; cpuSeconds?: number; geoRoutes?: number },
  ): void {
    const now = new Date().toISOString();
    const solves = delta.solves ?? 0;
    const cpuSeconds = delta.cpuSeconds ?? 0;
    const geoRoutes = delta.geoRoutes ?? 0;
    this.db
      .prepare(
        `INSERT INTO usage_monthly (user_id, year_month, solves_count, cpu_seconds_used, geo_routes_count, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id, year_month) DO UPDATE SET
           solves_count = solves_count + excluded.solves_count,
           cpu_seconds_used = cpu_seconds_used + excluded.cpu_seconds_used,
           geo_routes_count = geo_routes_count + excluded.geo_routes_count,
           updated_at = excluded.updated_at`,
      )
      .run(userId, yearMonth, solves, cpuSeconds, geoRoutes, now);
  }

  incrementGuestDailyUsage(
    ipHash: string,
    dayKey: string,
    delta: { solves?: number; geoRoutes?: number },
  ): void {
    const now = new Date().toISOString();
    const solves = delta.solves ?? 0;
    const geoRoutes = delta.geoRoutes ?? 0;
    this.db
      .prepare(
        `INSERT INTO guest_usage_daily (ip_hash, day_key, solves_count, geo_routes_count, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(ip_hash, day_key) DO UPDATE SET
           solves_count = solves_count + excluded.solves_count,
           geo_routes_count = geo_routes_count + excluded.geo_routes_count,
           updated_at = excluded.updated_at`,
      )
      .run(ipHash, dayKey, solves, geoRoutes, now);
  }

  private mapApiKeyRow(row: DbRow): ApiKeyRecord {
    let scopes: string[] = [];
    try {
      const parsed = JSON.parse(String(row.scopes_json));
      if (Array.isArray(parsed)) {
        scopes = parsed.map((v) => String(v));
      }
    } catch {}
    return {
      id: String(row.id),
      userId: String(row.user_id),
      name: String(row.name),
      keyPrefix: String(row.key_prefix),
      scopes,
      lastUsedAt: row.last_used_at === null ? null : String(row.last_used_at),
      expiresAt: row.expires_at === null ? null : String(row.expires_at),
      revokedAt: row.revoked_at === null ? null : String(row.revoked_at),
      createdAt: String(row.created_at),
    };
  }

  listApiKeysByUser(userId: string): ApiKeyRecord[] {
    const rows = this.db
      .prepare("SELECT * FROM api_keys WHERE user_id = ? ORDER BY created_at DESC")
      .all(userId) as DbRow[];
    return rows.map((r) => this.mapApiKeyRow(r));
  }

  countActiveApiKeysByUser(userId: string): number {
    const now = new Date().toISOString();
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM api_keys
         WHERE user_id = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)`,
      )
      .get(userId, now) as DbRow;
    return Number(row.cnt ?? 0);
  }

  findApiKeyByIdAndUser(id: string, userId: string): ApiKeyRecord | null {
    const row = this.db
      .prepare("SELECT * FROM api_keys WHERE id = ? AND user_id = ?")
      .get(id, userId) as DbRow | undefined;
    return row ? this.mapApiKeyRow(row) : null;
  }

  createApiKey(input: {
    id: string;
    userId: string;
    name: string;
    keyPrefix: string;
    keyHash: string;
    scopes: string[];
    expiresAt: string | null;
  }): ApiKeyRecord {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO api_keys (id, user_id, name, key_prefix, key_hash, scopes_json, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.id,
        input.userId,
        input.name.trim(),
        input.keyPrefix,
        input.keyHash,
        JSON.stringify(input.scopes),
        input.expiresAt,
        now,
      );
    const created = this.findApiKeyByIdAndUser(input.id, input.userId);
    if (!created) {
      throw new Error("Failed to load newly created API key");
    }
    return created;
  }

  revokeApiKey(id: string, userId: string): boolean {
    const now = new Date().toISOString();
    const res = this.db
      .prepare(
        "UPDATE api_keys SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL",
      )
      .run(now, id, userId);
    return Number(res.changes ?? 0) > 0;
  }

  listActiveSessionsByUser(userId: string): SessionRecord[] {
    const now = new Date().toISOString();
    const rows = this.db
      .prepare(
        `SELECT * FROM sessions
         WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?
         ORDER BY last_seen_at DESC`,
      )
      .all(userId, now) as DbRow[];
    return rows.map((row) => ({
      tokenHash: String(row.token_hash),
      userId: String(row.user_id),
      expiresAt: String(row.expires_at),
      ip: row.ip === null ? null : String(row.ip),
      userAgent: row.user_agent === null ? null : String(row.user_agent),
      createdAt: String(row.created_at),
      lastSeenAt: String(row.last_seen_at),
      revokedAt: row.revoked_at === null ? null : String(row.revoked_at),
    }));
  }

  deleteSessionByPrefix(userId: string, tokenHashPrefix: string): boolean {
    if (!/^[a-f0-9]{12,64}$/i.test(tokenHashPrefix)) return false;
    const now = new Date().toISOString();
    const res = this.db
      .prepare(
        `UPDATE sessions SET revoked_at = ?
         WHERE user_id = ? AND token_hash LIKE ? AND revoked_at IS NULL`,
      )
      .run(now, userId, `${tokenHashPrefix.toLowerCase()}%`);
    return Number(res.changes ?? 0) > 0;
  }

  getActiveSubscriptionByUser(userId: string): SubscriptionInfo | null {
    const row = this.db
      .prepare(
        `SELECT * FROM subscriptions
         WHERE user_id = ? AND status = 'active'
         ORDER BY created_at DESC LIMIT 1`,
      )
      .get(userId) as DbRow | undefined;
    if (!row) return null;
    const parsedPlan = PlanIdSchema.safeParse(String(row.plan_id));
    return {
      id: String(row.id),
      planId: parsedPlan.success ? parsedPlan.data : "free",
      status: String(row.status),
      provider: String(row.provider),
      currentPeriodStart: row.started_at === null ? null : String(row.started_at),
      currentPeriodEnd: row.expires_at === null ? null : String(row.expires_at),
      createdAt: String(row.created_at),
    };
  }

  upsertSubscriptionAndPlan(
    userId: string,
    planId: PlanId,
    provider = "self_serve",
  ): SubscriptionInfo {
    const now = new Date();
    const nowIso = now.toISOString();
    const expiresIso = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();
    const id = crypto.randomUUID();
    runInTransaction(this.db, () => {
      this.db
        .prepare("UPDATE users SET plan_id = ?, updated_at = ? WHERE id = ?")
        .run(planId, nowIso, userId);
      this.db
        .prepare("UPDATE subscriptions SET status = 'cancelled' WHERE user_id = ? AND status = 'active'")
        .run(userId);
      this.db
        .prepare(
          `INSERT INTO subscriptions (id, user_id, plan_id, status, provider, started_at, expires_at, created_at)
           VALUES (?, ?, ?, 'active', ?, ?, ?, ?)`,
        )
        .run(id, userId, planId, provider, nowIso, planId === "free" ? null : expiresIso, nowIso);
    });
    return {
      id,
      planId,
      status: "active",
      provider,
      currentPeriodStart: nowIso,
      currentPeriodEnd: planId === "free" ? null : expiresIso,
      createdAt: nowIso,
    };
  }

  listUsersAdmin(query: {
    limit: number;
    offset: number;
    yearMonth: string;
    search?: string;
    planId?: PlanId;
    status?: UserStatus;
  }): { items: AdminUserItem[]; total: number } {
    const conditions: string[] = [];
    const params: (string | number)[] = [];
    if (query.search && query.search.trim().length > 0) {
      const like = `%${query.search.trim().toLowerCase()}%`;
      conditions.push("(LOWER(u.email) LIKE ? OR LOWER(u.display_name) LIKE ?)");
      params.push(like, like);
    }
    if (query.planId) {
      conditions.push("u.plan_id = ?");
      params.push(query.planId);
    }
    if (query.status) {
      conditions.push("u.status = ?");
      params.push(query.status);
    }
    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const countRow = this.db
      .prepare(`SELECT COUNT(*) AS cnt FROM users u ${whereClause}`)
      .get(...params) as DbRow;
    const total = Number(countRow.cnt ?? 0);

    const rows = this.db
      .prepare(
        `SELECT
           u.id, u.email, u.display_name, u.role, u.plan_id, u.status, u.email_verified_at,
           u.locked_until, u.created_at,
           COALESCE(mfa.enabled, 0) AS mfa_enabled,
           COALESCE(um.solves_count, 0) AS solves_this_month,
           (SELECT MAX(s.last_seen_at) FROM sessions s WHERE s.user_id = u.id) AS last_login_at
         FROM users u
         LEFT JOIN usage_monthly um ON um.user_id = u.id AND um.year_month = ?
         LEFT JOIN user_mfa mfa ON mfa.user_id = u.id
         ${whereClause}
         ORDER BY u.created_at DESC
         LIMIT ? OFFSET ?`,
      )
      .all(query.yearMonth, ...params, query.limit, query.offset) as DbRow[];

    const items: AdminUserItem[] = rows.map((row) => {
      const parsedPlan = PlanIdSchema.safeParse(String(row.plan_id));
      return {
        id: String(row.id),
        email: String(row.email),
        displayName: String(row.display_name),
        role: normalizeUserRole(row.role),
        planId: parsedPlan.success ? parsedPlan.data : "free",
        status: String(row.status) === "active" ? "active" : "suspended",
        emailVerifiedAt: row.email_verified_at === null ? null : String(row.email_verified_at),
        mfaEnabled: Number(row.mfa_enabled ?? 0) === 1,
        lockedUntil:
          row.locked_until === null || row.locked_until === undefined
            ? null
            : String(row.locked_until),
        createdAt: String(row.created_at),
        lastLoginAt: row.last_login_at === null ? null : String(row.last_login_at),
        solvesThisMonth: Number(row.solves_this_month ?? 0),
      };
    });
    return { items, total };
  }

  updateUserAdmin(
    userId: string,
    patch: { planId?: PlanId; status?: UserStatus; role?: UserRole },
  ): UserRecord | null {
    const existing = this.findUserById(userId);
    if (!existing) return null;
    const now = new Date().toISOString();
    const nextPlanId = patch.planId ?? existing.planId;
    const nextStatus = patch.status ?? existing.status;
    const nextRole = patch.role ?? existing.role;
    this.db
      .prepare(
        "UPDATE users SET plan_id = ?, status = ?, role = ?, updated_at = ? WHERE id = ?",
      )
      .run(nextPlanId, nextStatus, nextRole, now, userId);
    if (nextStatus === "suspended") {
      this.revokeOtherSessions(userId, null);
    }
    return this.findUserById(userId);
  }

  listAuditLogsAdmin(query: {
    limit: number;
    offset: number;
    action?: string;
  }): { items: AdminAuditLogItem[]; total: number } {
    const conditions: string[] = [];
    const params: (string | number)[] = [];
    if (query.action && query.action.trim().length > 0) {
      conditions.push("a.action LIKE ?");
      params.push(`%${query.action.trim()}%`);
    }
    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const countRow = this.db
      .prepare(`SELECT COUNT(*) AS cnt FROM audit_logs a ${whereClause}`)
      .get(...params) as DbRow;
    const total = Number(countRow.cnt ?? 0);

    const rows = this.db
      .prepare(
        `SELECT a.id, a.actor_user_id, u.email AS actor_email, a.action, a.target_type, a.target_id, a.ip, a.meta_json, a.created_at
         FROM audit_logs a
         LEFT JOIN users u ON u.id = a.actor_user_id
         ${whereClause}
         ORDER BY a.id DESC
         LIMIT ? OFFSET ?`,
      )
      .all(...params, query.limit, query.offset) as DbRow[];

    const items: AdminAuditLogItem[] = rows.map((row) => ({
      id: Number(row.id),
      actorUserId: row.actor_user_id === null ? null : String(row.actor_user_id),
      actorEmail: row.actor_email === null ? null : String(row.actor_email),
      action: String(row.action),
      targetType: row.target_type === null ? null : String(row.target_type),
      targetId: row.target_id === null ? null : String(row.target_id),
      ipAddress: row.ip === null ? null : String(row.ip),
      metadataJson: row.meta_json === null ? null : String(row.meta_json),
      createdAt: String(row.created_at),
    }));
    return { items, total };
  }

  getAdminStats(yearMonth: string): AdminStatsResponse {
    const now = new Date().toISOString();
    const totalUsers = Number(
      (this.db.prepare("SELECT COUNT(*) AS cnt FROM users").get() as DbRow).cnt ?? 0,
    );
    const activeUsers = Number(
      (
        this.db
          .prepare("SELECT COUNT(*) AS cnt FROM users WHERE status = 'active'")
          .get() as DbRow
      ).cnt ?? 0,
    );
    const totalJobs = Number(
      (this.db.prepare("SELECT COUNT(*) AS cnt FROM jobs").get() as DbRow).cnt ?? 0,
    );
    const usageRow = this.db
      .prepare(
        `SELECT
           COALESCE(SUM(um.solves_count), 0) AS solves,
           COALESCE(SUM(um.cpu_seconds_used), 0) AS cpu,
           COALESCE(SUM(um.geo_routes_count), 0) AS geo
         FROM usage_monthly um
         INNER JOIN users u ON u.id = um.user_id
         WHERE um.year_month = ?`,
      )
      .get(yearMonth) as DbRow;
    const activeApiKeys = Number(
      (
        this.db
          .prepare(
            "SELECT COUNT(*) AS cnt FROM api_keys WHERE revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)",
          )
          .get(now) as DbRow
      ).cnt ?? 0,
    );
    const planRows = this.db
      .prepare("SELECT plan_id, COUNT(*) AS cnt FROM users GROUP BY plan_id")
      .all() as DbRow[];
    const usersByPlan: Record<string, number> = {};
    for (const r of planRows) {
      usersByPlan[String(r.plan_id)] = Number(r.cnt ?? 0);
    }
    return {
      totalUsers,
      activeUsers,
      totalJobs,
      solvesThisMonth: Number(usageRow.solves ?? 0),
      cpuSecondsThisMonth: Number(usageRow.cpu ?? 0),
      geoRoutesThisMonth: Number(usageRow.geo ?? 0),
      activeApiKeys,
      usersByPlan,
    };
  }

  createAuthToken(input: {
    tokenHash: string;
    userId: string;
    purpose: "password_reset" | "email_verify";
    expiresAt: string;
  }): void {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO auth_tokens (token_hash, user_id, purpose, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(input.tokenHash, input.userId, input.purpose, input.expiresAt, now);
  }

  consumeAuthToken(
    tokenHash: string,
    purpose: "password_reset" | "email_verify",
  ): { userId: string } | null {
    const now = new Date().toISOString();
    return runInTransaction(this.db, () => {
      const row = this.db
        .prepare(
          `SELECT user_id FROM auth_tokens
           WHERE token_hash = ? AND purpose = ? AND used_at IS NULL AND expires_at > ?`,
        )
        .get(tokenHash, purpose, now) as DbRow | undefined;
      if (!row) return null;
      this.db
        .prepare("UPDATE auth_tokens SET used_at = ? WHERE token_hash = ?")
        .run(now, tokenHash);
      return { userId: String(row.user_id) };
    });
  }

  markEmailVerified(userId: string): void {
    const now = new Date().toISOString();
    this.db
      .prepare("UPDATE users SET email_verified_at = COALESCE(email_verified_at, ?), updated_at = ? WHERE id = ?")
      .run(now, now, userId);
  }

  private mapBillingOrderRow(row: DbRow): BillingOrderItem {
    const parsedPlan = PlanIdSchema.safeParse(String(row.plan_id));
    const rawStatus = String(row.status);
    const status: BillingOrderStatus =
      rawStatus === "paid" || rawStatus === "failed" || rawStatus === "expired"
        ? rawStatus
        : "pending";
    return {
      id: String(row.id),
      userId: String(row.user_id),
      planId: parsedPlan.success ? parsedPlan.data : "starter",
      billingCycle: row.billing_cycle === "annual" ? "annual" : "monthly",
      amountVnd: Number(row.amount_vnd ?? 0),
      currency: String(row.currency ?? "VND"),
      provider: String(row.provider),
      status,
      paymentCode: String(row.payment_code),
      qrUrl: row.qr_url === null ? null : String(row.qr_url),
      paidAt: row.paid_at === null ? null : String(row.paid_at),
      createdAt: String(row.created_at),
    };
  }

  createBillingOrder(input: {
    id: string;
    userId: string;
    planId: PlanId;
    billingCycle?: BillingCycle;
    amountVnd: number;
    currency?: string;
    provider: string;
    paymentCode: string;
    qrUrl: string | null;
  }): BillingOrderItem {
    const now = new Date().toISOString();
    const currency = input.currency ?? "VND";
    const billingCycle: BillingCycle = input.billingCycle === "annual" ? "annual" : "monthly";
    this.db
      .prepare(
        `INSERT INTO billing_orders (
           id, user_id, plan_id, billing_cycle, amount_vnd, currency, provider, status, payment_code, qr_url, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`,
      )
      .run(
        input.id,
        input.userId,
        input.planId,
        billingCycle,
        input.amountVnd,
        currency,
        input.provider,
        input.paymentCode,
        input.qrUrl,
        now,
      );
    const created = this.findBillingOrderByPaymentCode(input.paymentCode);
    if (!created) {
      throw new Error("Failed to load newly created billing order");
    }
    return created;
  }

  listBillingOrdersByUser(userId: string): BillingOrderItem[] {
    const rows = this.db
      .prepare("SELECT * FROM billing_orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 50")
      .all(userId) as DbRow[];
    return rows.map((r) => this.mapBillingOrderRow(r));
  }

  findBillingOrderByPaymentCode(paymentCode: string): BillingOrderItem | null {
    const row = this.db
      .prepare("SELECT * FROM billing_orders WHERE payment_code = ?")
      .get(paymentCode) as DbRow | undefined;
    return row ? this.mapBillingOrderRow(row) : null;
  }

  markBillingOrderPaidAndActivatePlan(
    paymentCode: string,
    providerRef?: string | null,
  ): { order: BillingOrderItem; alreadyPaid: boolean } | null {
    const now = new Date().toISOString();
    return runInTransaction(this.db, () => {
      const existing = this.findBillingOrderByPaymentCode(paymentCode);
      if (!existing) return null;
      if (existing.status === "paid") {
        return { order: existing, alreadyPaid: true };
      }
      this.db
        .prepare(
          `UPDATE billing_orders
           SET status = 'paid', paid_at = ?, provider_ref = COALESCE(?, provider_ref)
           WHERE payment_code = ?`,
        )
        .run(now, providerRef ?? null, paymentCode);

      const durationDays = existing.billingCycle === "annual" ? 365 : 30;
      const expiresIso = new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000).toISOString();
      this.db
        .prepare("UPDATE users SET plan_id = ?, updated_at = ? WHERE id = ?")
        .run(existing.planId, now, existing.userId);
      this.db
        .prepare("UPDATE subscriptions SET status = 'cancelled' WHERE user_id = ? AND status = 'active'")
        .run(existing.userId);
      this.db
        .prepare(
          `INSERT INTO subscriptions (id, user_id, plan_id, status, provider, external_ref, started_at, expires_at, created_at)
           VALUES (?, ?, ?, 'active', ?, ?, ?, ?, ?)`,
        )
        .run(
          crypto.randomUUID(),
          existing.userId,
          existing.planId,
          existing.provider,
          providerRef ?? existing.paymentCode,
          now,
          expiresIso,
          now,
        );

      const updated = this.findBillingOrderByPaymentCode(paymentCode)!;
      return { order: updated, alreadyPaid: false };
    });
  }

  updateUserProfile(
    userId: string,
    patch: { displayName: string; avatarUrl?: string | null },
  ): UserRecord | null {
    const existing = this.findUserById(userId);
    if (!existing) return null;
    const now = new Date().toISOString();
    const nextAvatar = patch.avatarUrl === undefined ? existing.avatarUrl : patch.avatarUrl;
    this.db
      .prepare("UPDATE users SET display_name = ?, avatar_url = ?, updated_at = ? WHERE id = ?")
      .run(patch.displayName.trim(), nextAvatar, now, userId);
    return this.findUserById(userId);
  }

  getUserPreferencesJson(userId: string): string | null {
    const row = this.db
      .prepare("SELECT preferences_json FROM users WHERE id = ?")
      .get(userId) as DbRow | undefined;
    if (!row || row.preferences_json === null || row.preferences_json === undefined) {
      return null;
    }
    return String(row.preferences_json);
  }

  saveUserPreferencesJson(userId: string, json: string): void {
    const now = new Date().toISOString();
    this.db
      .prepare("UPDATE users SET preferences_json = ?, updated_at = ? WHERE id = ?")
      .run(json, now, userId);
  }

  revokeOtherSessionsWithCount(userId: string, keepTokenHash: string | null): number {
    const now = new Date().toISOString();
    if (keepTokenHash) {
      const res = this.db
        .prepare(
          "UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND token_hash != ? AND revoked_at IS NULL",
        )
        .run(now, userId, keepTokenHash);
      return Number(res.changes ?? 0);
    }
    const res = this.db
      .prepare("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL")
      .run(now, userId);
    return Number(res.changes ?? 0);
  }

  countJobsByUser(userId: string): number {
    const row = this.db
      .prepare("SELECT COUNT(*) AS cnt FROM jobs WHERE user_id = ?")
      .get(userId) as DbRow | undefined;
    return Number(row?.cnt ?? 0);
  }

  countActiveAdmins(): number {
    const row = this.db
      .prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin' AND status = 'active'")
      .get() as DbRow | undefined;
    return Number(row?.cnt ?? 0);
  }

  deleteUserAccount(userId: string): boolean {
    return runInTransaction(this.db, () => {
      this.db.prepare("DELETE FROM jobs WHERE user_id = ?").run(userId);
      const res = this.db.prepare("DELETE FROM users WHERE id = ?").run(userId);
      return Number(res.changes ?? 0) > 0;
    });
  }

  recordFailedLogin(
    userId: string,
    maxAttempts = 5,
    lockMinutes = 15,
  ): { failedLoginCount: number; lockedUntil: string | null; justLocked: boolean } {
    const now = new Date();
    const row = this.db
      .prepare("SELECT failed_login_count, locked_until FROM users WHERE id = ?")
      .get(userId) as DbRow | undefined;
    const prevCount = Number(row?.failed_login_count ?? 0);
    const nextCount = prevCount + 1;
    const justLocked = nextCount >= maxAttempts;
    const lockedUntil = justLocked
      ? new Date(now.getTime() + lockMinutes * 60 * 1000).toISOString()
      : null;
    this.db
      .prepare(
        "UPDATE users SET failed_login_count = ?, locked_until = ?, updated_at = ? WHERE id = ?",
      )
      .run(nextCount, lockedUntil, now.toISOString(), userId);
    return { failedLoginCount: nextCount, lockedUntil, justLocked };
  }

  resetLoginFailures(userId: string): void {
    const now = new Date().toISOString();
    this.db
      .prepare("UPDATE users SET failed_login_count = 0, locked_until = NULL, updated_at = ? WHERE id = ?")
      .run(now, userId);
  }

  listSecurityLogsForUser(userId: string, limit = 30): SecurityLogItem[] {
    const clamped = Math.max(1, Math.min(100, Math.round(limit)));
    const rows = this.db
      .prepare(
        `SELECT id, action, ip, meta_json, created_at
         FROM audit_logs
         WHERE actor_user_id = ? OR (target_type = 'user' AND target_id = ?)
         ORDER BY id DESC
         LIMIT ?`,
      )
      .all(userId, userId, clamped) as DbRow[];
    return rows.map((row) => ({
      id: Number(row.id),
      action: String(row.action),
      ipAddress: row.ip === null ? null : String(row.ip),
      metadataJson: row.meta_json === null ? null : String(row.meta_json),
      createdAt: String(row.created_at),
    }));
  }

  upsertPendingMfaSecret(userId: string, secretEncrypted: string): void {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO user_mfa (user_id, secret_encrypted, enabled, verified_at, created_at, updated_at)
         VALUES (?, ?, 0, NULL, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           secret_encrypted = excluded.secret_encrypted,
           enabled = 0,
           verified_at = NULL,
           updated_at = excluded.updated_at`,
      )
      .run(userId, secretEncrypted, now, now);
  }

  getUserMfa(
    userId: string,
  ): { secretEncrypted: string; enabled: boolean; verifiedAt: string | null } | null {
    const row = this.db
      .prepare("SELECT secret_encrypted, enabled, verified_at FROM user_mfa WHERE user_id = ?")
      .get(userId) as DbRow | undefined;
    if (!row) return null;
    return {
      secretEncrypted: String(row.secret_encrypted),
      enabled: Number(row.enabled) === 1,
      verifiedAt: row.verified_at === null ? null : String(row.verified_at),
    };
  }

  enableMfaWithRecoveryCodes(userId: string, codeHashes: string[]): void {
    const now = new Date().toISOString();
    runInTransaction(this.db, () => {
      this.db
        .prepare("UPDATE user_mfa SET enabled = 1, verified_at = ?, updated_at = ? WHERE user_id = ?")
        .run(now, now, userId);
      this.db.prepare("DELETE FROM user_recovery_codes WHERE user_id = ?").run(userId);
      const stmt = this.db.prepare(
        "INSERT INTO user_recovery_codes (user_id, code_hash, created_at) VALUES (?, ?, ?)",
      );
      for (const h of codeHashes) {
        stmt.run(userId, h, now);
      }
    });
  }

  disableUserMfa(userId: string): void {
    runInTransaction(this.db, () => {
      this.db.prepare("DELETE FROM user_mfa WHERE user_id = ?").run(userId);
      this.db.prepare("DELETE FROM user_recovery_codes WHERE user_id = ?").run(userId);
      this.db.prepare("DELETE FROM mfa_challenges WHERE user_id = ?").run(userId);
    });
  }

  consumeRecoveryCode(userId: string, codeHash: string): boolean {
    const now = new Date().toISOString();
    const res = this.db
      .prepare(
        `UPDATE user_recovery_codes
         SET used_at = ?
         WHERE user_id = ? AND code_hash = ? AND used_at IS NULL`,
      )
      .run(now, userId, codeHash);
    return Number(res.changes ?? 0) > 0;
  }

  createMfaChallenge(tokenHash: string, userId: string, expiresAt: string): void {
    const now = new Date().toISOString();
    this.db
      .prepare(
        "INSERT INTO mfa_challenges (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
      )
      .run(tokenHash, userId, expiresAt, now);
  }

  findActiveMfaChallenge(tokenHash: string): { userId: string } | null {
    const now = new Date().toISOString();
    const row = this.db
      .prepare(
        `SELECT user_id FROM mfa_challenges
         WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?`,
      )
      .get(tokenHash, now) as DbRow | undefined;
    if (!row) return null;
    return { userId: String(row.user_id) };
  }

  consumeMfaChallenge(tokenHash: string): { userId: string } | null {
    const now = new Date().toISOString();
    return runInTransaction(this.db, () => {
      const row = this.db
        .prepare(
          `SELECT user_id FROM mfa_challenges
           WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?`,
        )
        .get(tokenHash, now) as DbRow | undefined;
      if (!row) return null;
      this.db
        .prepare("UPDATE mfa_challenges SET used_at = ? WHERE token_hash = ?")
        .run(now, tokenHash);
      return { userId: String(row.user_id) };
    });
  }

  private mapProjectRow(row: DbRow): SavedProjectItem {
    let tags: string[] = [];
    try {
      const parsed = JSON.parse(String(row.tags_json ?? "[]"));
      if (Array.isArray(parsed)) tags = parsed.map((t) => String(t));
    } catch {}
    const rawSource = String(row.coordinate_source);
    const coordinateSource: SavedProjectItem["coordinateSource"] =
      rawSource === "geo" || rawSource === "explicit" ? rawSource : "mds";
    return {
      id: String(row.id),
      userId: String(row.user_id),
      name: String(row.name),
      description: row.description === null ? null : String(row.description),
      coordinateSource,
      n: Number(row.n ?? 0),
      tags,
      instanceJson: String(row.instance_json),
      configJson: row.config_json === null ? null : String(row.config_json),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  listProjectsByUser(userId: string): SavedProjectItem[] {
    const rows = this.db
      .prepare("SELECT * FROM saved_projects WHERE user_id = ? ORDER BY updated_at DESC")
      .all(userId) as DbRow[];
    return rows.map((r) => this.mapProjectRow(r));
  }

  countProjectsByUser(userId: string): number {
    const row = this.db
      .prepare("SELECT COUNT(*) AS cnt FROM saved_projects WHERE user_id = ?")
      .get(userId) as DbRow | undefined;
    return Number(row?.cnt ?? 0);
  }

  findProjectByIdAndUser(id: string, userId: string): SavedProjectItem | null {
    const row = this.db
      .prepare("SELECT * FROM saved_projects WHERE id = ? AND user_id = ?")
      .get(id, userId) as DbRow | undefined;
    return row ? this.mapProjectRow(row) : null;
  }

  createProject(input: {
    id: string;
    userId: string;
    name: string;
    description?: string | null;
    coordinateSource: "mds" | "explicit" | "geo";
    n: number;
    tags: string[];
    instanceJson: string;
    configJson?: string | null;
  }): SavedProjectItem {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO saved_projects (
           id, user_id, name, description, coordinate_source, n, tags_json, instance_json, config_json, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.id,
        input.userId,
        input.name.trim(),
        input.description ?? null,
        input.coordinateSource,
        input.n,
        JSON.stringify(input.tags),
        input.instanceJson,
        input.configJson ?? null,
        now,
        now,
      );
    const created = this.findProjectByIdAndUser(input.id, input.userId);
    if (!created) throw new Error("Failed to load newly created project");
    return created;
  }

  updateProject(
    id: string,
    userId: string,
    patch: {
      name?: string;
      description?: string | null;
      coordinateSource?: "mds" | "explicit" | "geo";
      n?: number;
      tags?: string[];
      instanceJson?: string;
      configJson?: string | null;
    },
  ): SavedProjectItem | null {
    const existing = this.findProjectByIdAndUser(id, userId);
    if (!existing) return null;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE saved_projects
         SET name = ?, description = ?, coordinate_source = ?, n = ?, tags_json = ?, instance_json = ?, config_json = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
      .run(
        patch.name !== undefined ? patch.name.trim() : existing.name,
        patch.description !== undefined ? patch.description : existing.description,
        patch.coordinateSource !== undefined ? patch.coordinateSource : existing.coordinateSource,
        patch.n !== undefined ? patch.n : existing.n,
        patch.tags !== undefined ? JSON.stringify(patch.tags) : JSON.stringify(existing.tags),
        patch.instanceJson !== undefined ? patch.instanceJson : existing.instanceJson,
        patch.configJson !== undefined ? patch.configJson : existing.configJson,
        now,
        id,
        userId,
      );
    return this.findProjectByIdAndUser(id, userId);
  }

  deleteProject(id: string, userId: string): boolean {
    const res = this.db
      .prepare("DELETE FROM saved_projects WHERE id = ? AND user_id = ?")
      .run(id, userId);
    return Number(res.changes ?? 0) > 0;
  }

  private mapRouteShareRow(row: DbRow): RouteShareItem {
    return {
      id: String(row.id),
      jobId: String(row.job_id),
      label: row.label === null ? null : String(row.label),
      expiresAt: String(row.expires_at),
      revokedAt: row.revoked_at === null ? null : String(row.revoked_at),
      viewCount: Number(row.view_count ?? 0),
      createdAt: String(row.created_at),
    };
  }

  createRouteShare(input: {
    id: string;
    tokenHash: string;
    jobId: string;
    userId: string;
    label: string | null;
    expiresAt: string;
  }): RouteShareItem {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO route_shares (id, token_hash, job_id, user_id, label, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.id,
        input.tokenHash,
        input.jobId,
        input.userId,
        input.label,
        input.expiresAt,
        now,
      );
    const row = this.db
      .prepare("SELECT * FROM route_shares WHERE id = ?")
      .get(input.id) as DbRow;
    return this.mapRouteShareRow(row);
  }

  listRouteSharesByUser(userId: string): RouteShareItem[] {
    const rows = this.db
      .prepare("SELECT * FROM route_shares WHERE user_id = ? ORDER BY created_at DESC LIMIT 100")
      .all(userId) as DbRow[];
    return rows.map((r) => this.mapRouteShareRow(r));
  }

  revokeRouteShare(id: string, userId: string): boolean {
    const now = new Date().toISOString();
    const res = this.db
      .prepare(
        "UPDATE route_shares SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL",
      )
      .run(now, id, userId);
    return Number(res.changes ?? 0) > 0;
  }

  findActiveRouteShareByHash(tokenHash: string): RouteShareItem | null {
    const now = new Date().toISOString();
    const row = this.db
      .prepare(
        `SELECT * FROM route_shares
         WHERE token_hash = ? AND revoked_at IS NULL AND expires_at > ?`,
      )
      .get(tokenHash, now) as DbRow | undefined;
    return row ? this.mapRouteShareRow(row) : null;
  }

  incrementRouteShareViews(id: string): void {
    this.db
      .prepare("UPDATE route_shares SET view_count = view_count + 1 WHERE id = ?")
      .run(id);
  }

  listBillingOrdersAdmin(query: {
    limit: number;
    offset: number;
    status?: string;
    search?: string;
  }): { items: AdminBillingOrderItem[]; total: number } {
    const conditions: string[] = [];
    const params: (string | number)[] = [];
    if (query.status && query.status.trim().length > 0) {
      conditions.push("bo.status = ?");
      params.push(query.status.trim());
    }
    if (query.search && query.search.trim().length > 0) {
      const like = `%${query.search.trim().toLowerCase()}%`;
      conditions.push(
        "(LOWER(bo.payment_code) LIKE ? OR LOWER(u.email) LIKE ? OR LOWER(u.display_name) LIKE ?)",
      );
      params.push(like, like, like);
    }
    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const countRow = this.db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM billing_orders bo
         JOIN users u ON u.id = bo.user_id
         ${whereClause}`,
      )
      .get(...params) as DbRow;
    const total = Number(countRow.cnt ?? 0);

    const rows = this.db
      .prepare(
        `SELECT bo.*, u.email AS user_email, u.display_name AS user_display_name
         FROM billing_orders bo
         JOIN users u ON u.id = bo.user_id
         ${whereClause}
         ORDER BY bo.created_at DESC
         LIMIT ? OFFSET ?`,
      )
      .all(...params, query.limit, query.offset) as DbRow[];

    const items: AdminBillingOrderItem[] = rows.map((row) => {
      const base = this.mapBillingOrderRow(row);
      return {
        ...base,
        userEmail: String(row.user_email),
        userDisplayName: String(row.user_display_name),
      };
    });
    return { items, total };
  }

  findBillingOrderById(id: string): BillingOrderItem | null {
    const row = this.db
      .prepare("SELECT * FROM billing_orders WHERE id = ?")
      .get(id) as DbRow | undefined;
    return row ? this.mapBillingOrderRow(row) : null;
  }

  updateBillingOrderStatus(id: string, status: "failed" | "expired"): boolean {
    const res = this.db
      .prepare("UPDATE billing_orders SET status = ? WHERE id = ? AND status = 'pending'")
      .run(status, id);
    return Number(res.changes ?? 0) > 0;
  }

  listAllApiKeysAdmin(limit: number, offset: number): { items: AdminApiKeyItem[]; total: number } {
    const countRow = this.db
      .prepare("SELECT COUNT(*) AS cnt FROM api_keys")
      .get() as DbRow;
    const total = Number(countRow.cnt ?? 0);

    const rows = this.db
      .prepare(
        `SELECT
           k.id, k.user_id, u.email AS user_email, k.name, k.key_prefix,
           k.scopes_json, k.last_used_at, k.expires_at, k.revoked_at, k.created_at
         FROM api_keys k
         JOIN users u ON u.id = k.user_id
         ORDER BY k.created_at DESC
         LIMIT ? OFFSET ?`,
      )
      .all(limit, offset) as DbRow[];

    const items: AdminApiKeyItem[] = rows.map((row) => {
      const mapped = this.mapApiKeyRow(row);
      return {
        id: mapped.id,
        userId: mapped.userId,
        userEmail: String(row.user_email),
        name: mapped.name,
        keyPrefix: mapped.keyPrefix,
        scopes: mapped.scopes,
        lastUsedAt: mapped.lastUsedAt,
        expiresAt: mapped.expiresAt,
        revokedAt: mapped.revokedAt,
        createdAt: mapped.createdAt,
      };
    });
    return { items, total };
  }

  revokeApiKeyByIdAdmin(id: string): boolean {
    const now = new Date().toISOString();
    const res = this.db
      .prepare("UPDATE api_keys SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL")
      .run(now, id);
    return Number(res.changes ?? 0) > 0;
  }

  listAllSharesAdmin(limit: number, offset: number): { items: AdminShareItem[]; total: number } {
    const countRow = this.db
      .prepare("SELECT COUNT(*) AS cnt FROM route_shares")
      .get() as DbRow;
    const total = Number(countRow.cnt ?? 0);

    const rows = this.db
      .prepare(
        `SELECT
           rs.id, rs.job_id, rs.user_id, u.email AS user_email,
           rs.label, rs.expires_at, rs.revoked_at, rs.view_count, rs.created_at
         FROM route_shares rs
         JOIN users u ON u.id = rs.user_id
         ORDER BY rs.created_at DESC
         LIMIT ? OFFSET ?`,
      )
      .all(limit, offset) as DbRow[];

    const items: AdminShareItem[] = rows.map((row) => ({
      id: String(row.id),
      jobId: String(row.job_id),
      userId: String(row.user_id),
      userEmail: String(row.user_email),
      label: row.label === null ? null : String(row.label),
      expiresAt: String(row.expires_at),
      revokedAt: row.revoked_at === null ? null : String(row.revoked_at),
      viewCount: Number(row.view_count ?? 0),
      createdAt: String(row.created_at),
    }));
    return { items, total };
  }

  revokeShareByIdAdmin(id: string): boolean {
    const now = new Date().toISOString();
    const res = this.db
      .prepare("UPDATE route_shares SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL")
      .run(now, id);
    return Number(res.changes ?? 0) > 0;
  }

  resetUserMonthlyUsage(userId: string, yearMonth: string): void {
    this.db
      .prepare("DELETE FROM usage_monthly WHERE user_id = ? AND year_month = ?")
      .run(userId, yearMonth);
  }

  appendAuditLog(input: AppendAuditLogInput): void {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, meta_json, ip, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.actorUserId,
        input.action,
        input.targetType ?? null,
        input.targetId ?? null,
        input.meta !== undefined ? JSON.stringify(input.meta) : null,
        input.ip ?? null,
        now,
      );
  }
}
