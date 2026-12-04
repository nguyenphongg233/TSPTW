import crypto from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { SolveRequestSchema, SolverConfigSchema } from "@tsptw/shared";
import type { ApiConfig } from "../config.js";
import type { JobRepository } from "../db/repository.js";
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
      config: {
        rateLimit: {
          max: deps.config.solveRateLimitMax,
          timeWindow: deps.config.solveRateLimitWindowMs,
          keyGenerator: (req: FastifyRequest) => req.ip,
        },
      },
      schema: {
        body: SolveRequestSchema,
      },
    },
    async (req, reply) => {
      const solverCfg = SolverConfigSchema.parse(req.body.config ?? {});
      const effectiveMaxTimeLimit = isAuthorizedAdmin(req, deps.config.adminApiKey)
        ? deps.config.adminMaxTimeLimitSec
        : deps.config.maxTimeLimitSec;
      if (solverCfg.timeLimitSec > effectiveMaxTimeLimit) {
        throw new ValidationError(
          400,
          "TIME_LIMIT_EXCEEDED",
          `timeLimitSec (${solverCfg.timeLimitSec}s) exceeds server limit (${effectiveMaxTimeLimit}s)`,
        );
      }

      const prepared = await prepareSolveInput(req.body, {
        presetLoader: deps.presetLoader,
        mdsCache: deps.mdsCache,
        geoRouting: deps.geoRouting,
        maxN: deps.config.maxN,
      });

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
