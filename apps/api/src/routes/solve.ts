import crypto from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { SolveRequestSchema, SolverConfigSchema } from "@tsptw/shared";
import type { ApiConfig } from "../config.js";
import type { AuthRepository } from "../db/auth-repository.js";
import type { JobRepository } from "../db/repository.js";
import { requireScope } from "../middleware/auth.js";
import { sha256Hex, type AuthService } from "../services/auth-service.js";
import { prepareSolveInput, ValidationError } from "../services/inp-validator.js";
import type { GeoRoutingService, JobMatrixCache } from "../services/geo-routing.js";
import type { JobManager } from "../services/job-manager.js";
import type { MdsCache } from "../services/mds-projector.js";
import type { PresetLoader } from "../services/preset-loader.js";

export interface SolveRouteDeps {
  config: ApiConfig;
  repo: JobRepository;
  jobManager: JobManager;
  presetLoader: PresetLoader;
  mdsCache: MdsCache;
  geoRouting: GeoRoutingService;
  jobMatrixCache: JobMatrixCache;
  authRepo?: AuthRepository;
  authService?: AuthService;
}

function currentYearMonth(date = new Date()): string {
  return date.toISOString().slice(0, 7);
}

function currentDayKey(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

function isAuthorizedAdmin(req: FastifyRequest, adminApiKey: string | null): boolean {
  if (!adminApiKey) return false;
  const headerVal = req.headers["x-tsptw-admin-key"];
  if (typeof headerVal !== "string" || headerVal.length === 0) return false;
  const expectedBuf = Buffer.from(adminApiKey, "utf8");
  const actualBuf = Buffer.from(headerVal, "utf8");
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

export function registerSolveRoutes(app: FastifyInstance, deps: SolveRouteDeps): void {
  const typed = app.withTypeProvider<ZodTypeProvider>();

  typed.post(
    "/api/v1/solve",
    {
      preHandler: requireScope("solve:write"),
      config: {
        rateLimit: {
          hook: "preValidation",
          max: (req: FastifyRequest) =>
            req.auth?.user ? req.auth.plan.rateLimitPerMin : deps.config.solveRateLimitMax,
          timeWindow: deps.config.solveRateLimitWindowMs,
          keyGenerator: (req: FastifyRequest) =>
            req.auth?.user ? `user:${req.auth.user.id}` : `ip:${req.ip}`,
        },
      },
      schema: {
        body: SolveRequestSchema,
      },
    },
    async (req, reply) => {
      const solverCfg = SolverConfigSchema.parse(req.body.config ?? {});
      const isPrivilegedAdmin = Boolean(
        req.auth?.isLegacyAdminKey ||
          req.auth?.user?.role === "admin" ||
          (!req.auth && isAuthorizedAdmin(req, deps.config.adminApiKey)),
      );

      if (req.auth?.kind === "guest" && !deps.config.allowGuestSolve && !isPrivilegedAdmin) {
        return reply.code(401).send({
          error: {
            code: "GUEST_SOLVE_DISABLED",
            message: "Sign in to submit solve jobs.",
          },
        });
      }

      const effectiveMaxTimeLimit = isPrivilegedAdmin
        ? deps.config.adminMaxTimeLimitSec
        : Math.min(
            deps.config.maxTimeLimitSec,
            req.auth?.plan.maxTimeLimitSec ?? deps.config.maxTimeLimitSec,
          );
      if (solverCfg.timeLimitSec > effectiveMaxTimeLimit) {
        throw new ValidationError(
          400,
          "TIME_LIMIT_EXCEEDED",
          `timeLimitSec (${solverCfg.timeLimitSec}s) exceeds server limit (${effectiveMaxTimeLimit}s)`,
        );
      }

      if (
        !isPrivilegedAdmin &&
        req.auth &&
        !req.auth.plan.allowedSolvers.includes(solverCfg.solver)
      ) {
        return reply.code(403).send({
          error: {
            code: "PLAN_SOLVER_NOT_ALLOWED",
            message: `Solver '${solverCfg.solver}' is not available on your ${req.auth.plan.name} plan.`,
            details: {
              solver: solverCfg.solver,
              allowedSolvers: req.auth.plan.allowedSolvers,
              planId: req.auth.plan.id,
            },
          },
        });
      }

      const yearMonth = currentYearMonth();
      const dayKey = currentDayKey();
      const guestIpHash = sha256Hex(req.ip || "127.0.0.1");

      if (!isPrivilegedAdmin && deps.authRepo) {
        if (req.auth?.user && req.auth.plan.monthlySolveLimit !== null) {
          const monthly = deps.authRepo.getUserMonthlyUsage(req.auth.user.id, yearMonth);
          if (monthly.solvesCount >= req.auth.plan.monthlySolveLimit) {
            return reply.code(429).send({
              error: {
                code: "MONTHLY_SOLVE_LIMIT_EXCEEDED",
                message: `Monthly solve limit reached (${monthly.solvesCount}/${req.auth.plan.monthlySolveLimit}) for your ${req.auth.plan.name} plan.`,
                details: {
                  used: monthly.solvesCount,
                  limit: req.auth.plan.monthlySolveLimit,
                  period: yearMonth,
                  planId: req.auth.plan.id,
                },
              },
            });
          }
        } else if (req.auth?.kind === "guest" && req.auth.plan.dailySolveLimit !== null) {
          const dailyUsed = deps.authRepo.getGuestDailyUsage(guestIpHash, dayKey);
          if (dailyUsed >= req.auth.plan.dailySolveLimit) {
            return reply.code(429).send({
              error: {
                code: "DAILY_SOLVE_LIMIT_EXCEEDED",
                message: `Daily guest solve limit reached (${dailyUsed}/${req.auth.plan.dailySolveLimit}). Sign in for a higher quota.`,
                details: {
                  used: dailyUsed,
                  limit: req.auth.plan.dailySolveLimit,
                  period: dayKey,
                  planId: req.auth.plan.id,
                },
              },
            });
          }
        }
      }

      const prepared = await prepareSolveInput(req.body, {
        presetLoader: deps.presetLoader,
        mdsCache: deps.mdsCache,
        geoRouting: deps.geoRouting,
        maxN: deps.config.maxN,
      });

      const effectiveMaxN = isPrivilegedAdmin
        ? deps.config.maxN
        : Math.min(deps.config.maxN, req.auth?.plan.maxN ?? deps.config.maxN);
      if (prepared.problem.n > effectiveMaxN) {
        return reply.code(403).send({
          error: {
            code: "PLAN_MAX_N_EXCEEDED",
            message: `Instance size N=${prepared.problem.n} exceeds your ${req.auth?.plan.name ?? "current"} plan limit (max N=${effectiveMaxN}).`,
            details: {
              maxN: effectiveMaxN,
              actualN: prepared.problem.n,
              planId: req.auth?.plan.id,
            },
          },
        });
      }

      const jobId = crypto.randomUUID();
      deps.jobMatrixCache.set(jobId, {
        n: prepared.problem.n,
        travelMatrix: prepared.problem.travelMatrix,
      });

      deps.repo.createJob({
        id: jobId,
        solver: solverCfg.solver,
        inputKind: prepared.inputKind,
        suite: prepared.suite,
        instanceLabel: prepared.instanceLabel,
        instanceHash: prepared.instanceHash,
        n: prepared.problem.n,
        config: solverCfg,
        coordinateSource: prepared.coordinateSource,
        customers: prepared.problem.customers,
        coords: prepared.coords,
        userId: req.auth?.user?.id ?? null,
        guestIpHash: req.auth?.kind === "guest" ? guestIpHash : null,
      });

      try {
        deps.jobManager.enqueueJob({
          jobId,
          config: solverCfg,
          presetFilePath: prepared.presetFilePath,
          rawInpToWrite: prepared.rawInpToWrite,
        });
      } catch (err) {
        deps.repo.markTerminal(jobId, "failed", err instanceof Error ? err.message : "Failed to enqueue job");
        throw err;
      }

      if (deps.authRepo) {
        if (req.auth?.user) {
          deps.authRepo.incrementMonthlyUsage(req.auth.user.id, yearMonth, { solves: 1 });
        } else if (req.auth?.kind === "guest" && !isPrivilegedAdmin) {
          deps.authRepo.incrementGuestDailyUsage(guestIpHash, dayKey, { solves: 1 });
        }
      }

      const currentStatus = deps.repo.getJobStatus(jobId) ?? "queued";
      return reply.code(202).send({
        jobId,
        status: currentStatus,
        streamUrl: `/api/v1/jobs/${jobId}/stream`,
        instanceLabel: prepared.instanceLabel,
        n: prepared.problem.n,
        coordinateSource: prepared.coordinateSource,
        coords: prepared.coords,
        ...(prepared.routingMeta ? { routingMeta: prepared.routingMeta } : {}),
      });
    },
  );
}
