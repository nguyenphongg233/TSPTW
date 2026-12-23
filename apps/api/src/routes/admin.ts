import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { FastifyInstance, FastifyReply } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import {
  AdminApiKeysListResponseSchema,
  AdminAuditLogsResponseSchema,
  AdminBillingOrdersListResponseSchema,
  AdminRuntimeStateResponseSchema,
  AdminSharesListResponseSchema,
  AdminStatsResponseSchema,
  AdminSystemHealthResponseSchema,
  AdminUpdateRuntimeConfigRequestSchema,
  AdminUpdateUserRequestSchema,
  AdminUsersListResponseSchema,
  AuthUserSchema,
  BillingOrderItemSchema,
  BillingOrderStatusSchema,
  JobStatusSchema,
  PlanIdSchema,
  UserStatusSchema,
} from "@tsptw/shared";
import type { ApiConfig } from "../config.js";
import type { AuthRepository } from "../db/auth-repository.js";
import type { JobRepository } from "../db/repository.js";
import { requirePermission } from "../middleware/auth.js";
import type { AuthService } from "../services/auth-service.js";
import { ValidationError } from "../services/inp-validator.js";
import type { JobManager } from "../services/job-manager.js";

export interface AdminRouteDeps {
  authService: AuthService;
  authRepo: AuthRepository;
  jobManager: JobManager;
  repo: JobRepository;
  config: ApiConfig;
}

const AdminUsersQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
  search: z.string().max(160).optional(),
  planId: PlanIdSchema.optional(),
  status: UserStatusSchema.optional(),
});

const AdminAuditLogsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  action: z.string().max(120).optional(),
});

const AdminBillingOrdersQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
  status: BillingOrderStatusSchema.optional(),
  search: z.string().max(160).optional(),
});

const PaginationQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

const IdParamsSchema = z.object({
  id: z.string().min(1).max(128),
});

const RuntimeLimitsResponseSchema = z.object({
  maxConcurrentJobs: z.number().int().min(1),
  maxQueueDepth: z.number().int().min(1),
  acceptingNewJobs: z.boolean(),
});

const KillJobBodySchema = z
  .object({
    reason: z.string().trim().min(10).max(300).optional(),
  })
  .optional();

const ClearQueueBodySchema = z
  .object({
    reason: z.string().trim().min(1).max(200).optional(),
  })
  .optional();

function setNoStoreHeaders(reply: FastifyReply): void {
  reply.header("Cache-Control", "no-store");
}

function isBinaryExecutable(binPath: string): boolean {
  if (!binPath) return false;
  if (path.isAbsolute(binPath) || binPath.includes(path.sep)) {
    try {
      fs.accessSync(binPath, fs.constants.X_OK);
      return true;
    } catch {
      return false;
    }
  }
  const pathEnv = process.env.PATH ?? "";
  for (const dir of pathEnv.split(path.delimiter)) {
    if (!dir) continue;
    try {
      fs.accessSync(path.join(dir, binPath), fs.constants.X_OK);
      return true;
    } catch {
      continue;
    }
  }
  return false;
}

export function registerAdminRoutes(app: FastifyInstance, deps: AdminRouteDeps): void {
  const typed = app.withTypeProvider<ZodTypeProvider>();

  typed.get(
    "/api/v1/admin/stats",
    {
      preHandler: requirePermission("stats:read"),
      schema: {
        response: {
          200: AdminStatsResponseSchema,
        },
      },
    },
    async (_req, reply) => {
      setNoStoreHeaders(reply);
      return deps.authService.getAdminStats();
    },
  );

  typed.get(
    "/api/v1/admin/health",
    {
      preHandler: requirePermission("health:read"),
      schema: {
        response: {
          200: AdminSystemHealthResponseSchema,
        },
      },
    },
    async (_req, reply) => {
      setNoStoreHeaders(reply);
      const stats = deps.jobManager.getHealthStats();
      const limits = deps.jobManager.getLimits();
      const pythonAvailable = isBinaryExecutable(deps.config.pythonBin);
      const ortoolsScriptAvailable = fs.existsSync(deps.config.ortoolsScript);
      let sqliteSizeBytes: number | null = null;
      if (deps.config.sqlitePath && deps.config.sqlitePath !== ":memory:") {
        try {
          sqliteSizeBytes = fs.statSync(deps.config.sqlitePath).size;
        } catch {
          sqliteSizeBytes = null;
        }
      }
      const memory = process.memoryUsage();
      return {
        status: stats.solverBinaryAvailable ? ("ok" as const) : ("degraded" as const),
        solverBinaryAvailable: stats.solverBinaryAvailable,
        solverBinPath: deps.config.solverBin,
        solverVersion: process.env.SOLVER_VERSION?.trim() || "ALNS-4VND-EP v2.0",
        pythonAvailable,
        ortoolsScriptAvailable,
        osrmBaseUrl: deps.config.osrmBaseUrl,
        sqliteSizeBytes,
        uptimeSec: process.uptime(),
        memoryRssBytes: memory.rss,
        memoryHeapUsedBytes: memory.heapUsed,
        cpuCount: Math.max(1, os.cpus().length),
        activeJobs: stats.activeJobs,
        queuedJobs: stats.queuedJobs,
        acceptingNewJobs: limits.acceptingNewJobs,
        allowGuestSolve: deps.config.allowGuestSolve,
        allowSelfServePlanSwitch: deps.config.allowSelfServePlanSwitch,
      };
    },
  );

  typed.get(
    "/api/v1/admin/runtime",
    {
      preHandler: requirePermission("runtime:read"),
      schema: {
        response: {
          200: AdminRuntimeStateResponseSchema,
        },
      },
    },
    async (_req, reply) => {
      setNoStoreHeaders(reply);
      const snapshot = deps.jobManager.getLiveRuntimeSnapshot();
      const emailCache = new Map<string, string | null>();
      const resolveUserInfo = (jobId: string) => {
        const job = deps.repo.getJobById(jobId);
        const owner = deps.repo.getJobOwner(jobId);
        const userId = owner?.userId ?? null;
        let userEmail: string | null = null;
        if (userId) {
          if (emailCache.has(userId)) {
            userEmail = emailCache.get(userId) ?? null;
          } else {
            const user = deps.authRepo.findUserById(userId);
            userEmail = user?.email ?? null;
            emailCache.set(userId, userEmail);
          }
        }
        return {
          userId,
          userEmail,
          instanceLabel: job?.instanceLabel ?? jobId,
          n: job?.n ?? 0,
        };
      };

      const activeJobs = snapshot.activeJobs.map((job) => {
        const info = resolveUserInfo(job.jobId);
        return {
          jobId: job.jobId,
          userId: info.userId,
          userEmail: info.userEmail,
          instanceLabel: info.instanceLabel,
          n: info.n,
          solver: job.solver,
          timeLimitSec: job.timeLimitSec,
          pid: job.pid,
          startedAt: new Date(job.startedAtMs).toISOString(),
          elapsedMs: Math.round(job.elapsedMs),
          latestIter: job.latestIter,
          latestBestCost: job.latestBestCost,
          feasible: job.feasible,
          cancelRequested: job.cancelRequested,
        };
      });

      const queuedJobs = snapshot.queuedJobs.map((job) => {
        const info = resolveUserInfo(job.jobId);
        return {
          position: job.position,
          jobId: job.jobId,
          userId: info.userId,
          userEmail: info.userEmail,
          instanceLabel: info.instanceLabel,
          n: info.n,
          solver: job.solver,
          timeLimitSec: job.timeLimitSec,
          enqueuedAt: new Date(job.enqueuedAtMs).toISOString(),
        };
      });

      return {
        acceptingNewJobs: snapshot.acceptingNewJobs,
        maxConcurrentJobs: snapshot.maxConcurrentJobs,
        maxQueueDepth: snapshot.maxQueueDepth,
        activeCount: activeJobs.length,
        queuedCount: queuedJobs.length,
        activeJobs,
        queuedJobs,
        serverTime: new Date().toISOString(),
      };
    },
  );

  typed.patch(
    "/api/v1/admin/runtime",
    {
      preHandler: requirePermission("runtime:manage"),
      schema: {
        body: AdminUpdateRuntimeConfigRequestSchema,
        response: {
          200: RuntimeLimitsResponseSchema,
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      const updated = deps.jobManager.updateRuntimeLimits(req.body);
      deps.authService.recordAdminAudit(
        req.auth.user!,
        "admin.runtime_update",
        "runtime",
        "job_manager",
        req.ip || null,
        { patch: req.body, next: updated },
      );
      return updated;
    },
  );

  typed.post(
    "/api/v1/admin/jobs/:id/cancel",
    {
      preHandler: requirePermission("jobs:manage"),
      schema: {
        params: IdParamsSchema,
        response: {
          200: z.object({
            ok: z.boolean(),
            jobId: z.string(),
            status: JobStatusSchema,
          }),
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      const status = deps.jobManager.cancelJob(req.params.id);
      if (!status) {
        throw new ValidationError(404, "JOB_NOT_FOUND", "Job was not found");
      }
      deps.authService.recordAdminAudit(
        req.auth.user!,
        "admin.job_cancel",
        "job",
        req.params.id,
        req.ip || null,
        { status },
      );
      return { ok: true, jobId: req.params.id, status };
    },
  );

  typed.post(
    "/api/v1/admin/jobs/:id/kill",
    {
      preHandler: requirePermission("jobs:manage"),
      schema: {
        params: IdParamsSchema,
        body: KillJobBodySchema,
        response: {
          200: z.object({
            ok: z.boolean(),
            jobId: z.string(),
            status: JobStatusSchema,
          }),
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      const reason = req.body?.reason?.trim() || undefined;
      const status = deps.jobManager.forceKillJob(req.params.id);
      if (!status) {
        throw new ValidationError(404, "JOB_NOT_FOUND", "Job was not found");
      }
      deps.authService.recordAdminAudit(
        req.auth.user!,
        "admin.job_kill",
        "job",
        req.params.id,
        req.ip || null,
        reason ? { status, reason } : { status },
      );
      return { ok: true, jobId: req.params.id, status };
    },
  );

  typed.post(
    "/api/v1/admin/jobs/:id/promote",
    {
      preHandler: requirePermission("jobs:manage"),
      schema: {
        params: IdParamsSchema,
        response: {
          200: z.object({
            ok: z.boolean(),
            jobId: z.string(),
          }),
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      const promoted = deps.jobManager.promoteQueuedJob(req.params.id);
      if (!promoted) {
        throw new ValidationError(404, "JOB_NOT_QUEUED", "Job is not currently in the queue");
      }
      deps.authService.recordAdminAudit(
        req.auth.user!,
        "admin.job_promote",
        "job",
        req.params.id,
        req.ip || null,
      );
      return { ok: true, jobId: req.params.id };
    },
  );

  typed.post(
    "/api/v1/admin/queue/clear",
    {
      preHandler: requirePermission("runtime:manage"),
      schema: {
        body: ClearQueueBodySchema,
        response: {
          200: z.object({
            ok: z.boolean(),
            clearedCount: z.number().int().nonnegative(),
          }),
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      const reason = req.body?.reason ?? "Queue cleared by administrator";
      const clearedCount = deps.jobManager.clearQueue(reason);
      deps.authService.recordAdminAudit(
        req.auth.user!,
        "admin.queue_clear",
        "runtime",
        "queue",
        req.ip || null,
        { clearedCount, reason },
      );
      return { ok: true, clearedCount };
    },
  );

  typed.get(
    "/api/v1/admin/users",
    {
      preHandler: requirePermission("users:read"),
      schema: {
        querystring: AdminUsersQuerySchema,
        response: {
          200: AdminUsersListResponseSchema,
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      return deps.authService.listUsersAdmin(req.query);
    },
  );

  typed.patch(
    "/api/v1/admin/users/:id",
    {
      preHandler: requirePermission("users:manage"),
      schema: {
        params: IdParamsSchema,
        body: AdminUpdateUserRequestSchema,
        response: {
          200: AuthUserSchema,
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      return deps.authService.updateUserAdmin(
        req.auth.user!,
        req.params.id,
        req.body,
        req.ip || null,
      );
    },
  );

  typed.post(
    "/api/v1/admin/users/:id/revoke-sessions",
    {
      preHandler: requirePermission("security:manage"),
      schema: {
        params: IdParamsSchema,
        response: {
          200: z.object({
            ok: z.boolean(),
            revokedCount: z.number().int().nonnegative(),
          }),
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      return deps.authService.revokeAllUserSessionsAdmin(
        req.auth.user!,
        req.params.id,
        req.ip || null,
      );
    },
  );

  typed.post(
    "/api/v1/admin/users/:id/unlock",
    {
      preHandler: requirePermission("security:manage"),
      schema: {
        params: IdParamsSchema,
        response: {
          200: z.object({ ok: z.boolean() }),
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      return deps.authService.unlockUserAccountAdmin(
        req.auth.user!,
        req.params.id,
        req.ip || null,
      );
    },
  );

  typed.post(
    "/api/v1/admin/users/:id/reset-mfa",
    {
      preHandler: requirePermission("security:manage"),
      schema: {
        params: IdParamsSchema,
        response: {
          200: z.object({ ok: z.boolean() }),
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      return deps.authService.resetUserMfaAdmin(
        req.auth.user!,
        req.params.id,
        req.ip || null,
      );
    },
  );

  typed.post(
    "/api/v1/admin/users/:id/reset-quota",
    {
      preHandler: requirePermission("users:manage"),
      schema: {
        params: IdParamsSchema,
        response: {
          200: z.object({ ok: z.boolean() }),
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      return deps.authService.resetUserQuotaAdmin(
        req.auth.user!,
        req.params.id,
        req.ip || null,
      );
    },
  );

  typed.post(
    "/api/v1/admin/users/:id/send-password-reset",
    {
      preHandler: requirePermission("security:manage"),
      schema: {
        params: IdParamsSchema,
        response: {
          200: z.object({
            ok: z.boolean(),
            message: z.string(),
          }),
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      const res = deps.authService.sendPasswordResetAdmin(
        req.auth.user!,
        req.params.id,
        req.ip || null,
      );
      return { ok: res.ok, message: res.message };
    },
  );

  typed.get(
    "/api/v1/admin/billing/orders",
    {
      preHandler: requirePermission("billing:manage"),
      schema: {
        querystring: AdminBillingOrdersQuerySchema,
        response: {
          200: AdminBillingOrdersListResponseSchema,
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      return deps.authService.listBillingOrdersAdmin(req.query);
    },
  );

  typed.post(
    "/api/v1/admin/billing/orders/:id/approve",
    {
      preHandler: requirePermission("billing:manage"),
      schema: {
        params: IdParamsSchema,
        response: {
          200: z.object({
            ok: z.boolean(),
            order: BillingOrderItemSchema,
            alreadyPaid: z.boolean(),
          }),
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      return deps.authService.approveBillingOrderAdmin(
        req.auth.user!,
        req.params.id,
        req.ip || null,
      );
    },
  );

  typed.post(
    "/api/v1/admin/billing/orders/:id/fail",
    {
      preHandler: requirePermission("billing:manage"),
      schema: {
        params: IdParamsSchema,
        response: {
          200: z.object({ ok: z.boolean() }),
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      return deps.authService.failBillingOrderAdmin(
        req.auth.user!,
        req.params.id,
        req.ip || null,
      );
    },
  );

  typed.get(
    "/api/v1/admin/api-keys",
    {
      preHandler: requirePermission("security:manage"),
      schema: {
        querystring: PaginationQuerySchema,
        response: {
          200: AdminApiKeysListResponseSchema,
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      return deps.authService.listAllApiKeysAdmin(req.query);
    },
  );

  typed.delete(
    "/api/v1/admin/api-keys/:id",
    {
      preHandler: requirePermission("security:manage"),
      schema: {
        params: IdParamsSchema,
        response: {
          200: z.object({ ok: z.boolean() }),
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      return deps.authService.revokeApiKeyAdmin(
        req.auth.user!,
        req.params.id,
        req.ip || null,
      );
    },
  );

  typed.get(
    "/api/v1/admin/shares",
    {
      preHandler: requirePermission("shares:manage"),
      schema: {
        querystring: PaginationQuerySchema,
        response: {
          200: AdminSharesListResponseSchema,
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      return deps.authService.listAllSharesAdmin(req.query);
    },
  );

  typed.delete(
    "/api/v1/admin/shares/:id",
    {
      preHandler: requirePermission("shares:manage"),
      schema: {
        params: IdParamsSchema,
        response: {
          200: z.object({ ok: z.boolean() }),
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      return deps.authService.revokeShareAdmin(
        req.auth.user!,
        req.params.id,
        req.ip || null,
      );
    },
  );

  typed.get(
    "/api/v1/admin/audit-logs",
    {
      preHandler: requirePermission("audit:read"),
      schema: {
        querystring: AdminAuditLogsQuerySchema,
        response: {
          200: AdminAuditLogsResponseSchema,
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      return deps.authService.listAuditLogsAdmin(req.query);
    },
  );
}
