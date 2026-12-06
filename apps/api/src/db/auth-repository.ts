import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  PlanIdSchema,
  SolverEngineSchema,
  type AuthUser,
  type PlanId,
  type PlanInfo,
  type SolverEngine,
  type UserRole,
  type UserStatus,
} from "@tsptw/shared";
import { runInTransaction } from "./client.js";

type DbRow = Record<string, unknown>;

export interface UserRecord extends AuthUser {
  passwordHash: string | null;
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
    monthlySolveLimit: 100,
    dailySolveLimit: null,
    maxN: 500,
    maxTimeLimitSec: 15,
    allowedSolvers: ["alns", "heuristic", "ortools_gls", "ortools_cpsat"],
    rateLimitPerMin: 6,
    maxApiKeys: 2,
    historyRetentionDays: 30,
    allowPdfExport: true,
    priceVndMonth: 199000,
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
    priceVndMonth: 799000,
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
        `INSERT OR IGNORE INTO plans (
          id, name, monthly_solve_limit, daily_solve_limit, max_n, max_time_limit_sec,
          allowed_solvers_json, rate_limit_per_min, max_api_keys, history_retention_days,
          allow_pdf_export, price_vnd_month
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
    const parsedPlan = PlanIdSchema.safeParse(String(row.plan_id));
    return {
      id,
      email: String(row.email),
      passwordHash,
      displayName: String(row.display_name),
      avatarUrl: row.avatar_url === null ? null : String(row.avatar_url),
      role: (row.role as UserRole) === "admin" ? "admin" : "user",
      planId: parsedPlan.success ? parsedPlan.data : "free",
      status: String(row.status) === "active" ? "active" : "suspended",
      hasPassword: passwordHash !== null && passwordHash.length > 0,
      providers,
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
