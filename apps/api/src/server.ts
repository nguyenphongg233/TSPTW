import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import {
  hasZodFastifySchemaValidationErrors,
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
} from "fastify-type-provider-zod";
import { loadApiConfig, type ApiConfig } from "./config.js";
import { openSqliteDatabase } from "./db/client.js";
import { JobRepository } from "./db/repository.js";
import { registerGeoRoutes } from "./routes/geo.js";
import { registerJobsRoutes } from "./routes/jobs.js";
import { registerPresetsRoutes } from "./routes/presets.js";
import { registerSolveRoutes } from "./routes/solve.js";
import { GeoRoutingService, JobMatrixCache } from "./services/geo-routing.js";
import { ValidationError } from "./services/inp-validator.js";
import { JobManager, JobManagerError } from "./services/job-manager.js";
import { MdsCache } from "./services/mds-projector.js";
import { PresetLoader } from "./services/preset-loader.js";

export interface BuildServerOptions {
  config?: Partial<ApiConfig>;
  logger?: boolean;
  watchdogGraceMs?: number;
  killGraceMs?: number;
}

export interface BuiltServer {
  app: FastifyInstance;
  config: ApiConfig;
  repo: JobRepository;
  jobManager: JobManager;
  presetLoader: PresetLoader;
  mdsCache: MdsCache;
  geoRouting: GeoRoutingService;
  jobMatrixCache: JobMatrixCache;
}

function resolveCorsOrigin(raw: string): true | Array<string | RegExp> {
  const trimmed = raw.trim();
  if (trimmed === "*" || trimmed.length === 0) return true;
  return trimmed
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
    .map((entry) => {
      if (entry.includes("*")) {
        const escaped = entry
          .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
          .replace(/\*/g, "[^/]+");
        return new RegExp(`^${escaped}$`);
      }
      return entry;
    });
}

export async function buildServer(options: BuildServerOptions = {}): Promise<BuiltServer> {
  const config = loadApiConfig(options.config);
  const app = Fastify({
    logger: options.logger ?? true,
    bodyLimit: config.bodyLimitBytes,
    trustProxy: config.trustProxy,
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(cors, {
    origin: resolveCorsOrigin(config.corsOrigin),
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Last-Event-ID", "x-tsptw-admin-key"],
  });

  await app.register(rateLimit, {
    max: config.rateLimitMax,
    timeWindow: config.rateLimitWindowMs,
    keyGenerator: (req) => req.ip,
    errorResponseBuilder: (_req, context) => ({
      statusCode: 429,
      error: {
        code: "RATE_LIMIT_EXCEEDED",
        message: `Rate limit exceeded. Retry in ${Math.ceil(context.ttl / 1000)}s.`,
      },
    }),
  });

  await app.register(swagger, {
    openapi: {
      openapi: "3.1.0",
      info: {
        title: "TSPTW Commercial Solver API",
        version: "1.0.0",
        description:
          "Open/Closed TSPTW Solver-as-a-Service (C++20 ALNS-VND-TWPX) with live SSE telemetry.",
      },
    },
    transform: jsonSchemaTransform,
  });

  await app.register(swaggerUi, {
    routePrefix: "/api/docs",
  });

  const db = openSqliteDatabase(config.sqlitePath);
  const repo = new JobRepository(db, config.maxStoredJobs);
  repo.markOrphanedJobsFailed();
  const presetLoader = new PresetLoader(config.dataRoot);
  const mdsCache = new MdsCache(256);
  const geoRouting = new GeoRoutingService({
    osrmBaseUrl: config.osrmBaseUrl,
    osrmTimeoutMs: config.osrmTimeoutMs,
  });
  const jobMatrixCache = new JobMatrixCache(128);
  const jobManager = new JobManager(repo, {
    solverBin: config.solverBin,
    pythonBin: config.pythonBin,
    ortoolsScript: config.ortoolsScript,
    tempDir: config.tempDir,
    maxConcurrentJobs: config.maxConcurrentJobs,
    maxQueueDepth: config.maxQueueDepth,
    watchdogGraceMs: options.watchdogGraceMs,
    killGraceMs: options.killGraceMs,
    logger: app.log,
  });

  app.setErrorHandler((err: FastifyError, _req, reply) => {
    if (err instanceof ValidationError) {
      return reply.code(err.statusCode).send({
        error: {
          code: err.code,
          message: err.message,
          ...(err.details !== undefined ? { details: err.details } : {}),
        },
      });
    }
    if (err instanceof JobManagerError) {
      return reply.code(err.statusCode).send({
        error: {
          code: err.code,
          message: err.message,
        },
      });
    }
    if (hasZodFastifySchemaValidationErrors(err)) {
      return reply.code(400).send({
        error: {
          code: "VALIDATION_ERROR",
          message: "Request validation failed",
          details: err.validation,
        },
      });
    }
    if (err.code === "FST_ERR_CTP_BODY_TOO_LARGE" || err.statusCode === 413) {
      return reply.code(413).send({
        error: {
          code: "PAYLOAD_TOO_LARGE",
          message: `Request body exceeds maximum allowed size of ${config.bodyLimitBytes} bytes`,
        },
      });
    }
    const rawErr = err as { statusCode?: number; error?: { code?: string; message?: string } };
    if (rawErr.statusCode === 429 || rawErr.error?.code === "RATE_LIMIT_EXCEEDED") {
      return reply.code(429).send({
        error: {
          code: "RATE_LIMIT_EXCEEDED",
          message: rawErr.error?.message ?? err.message,
        },
      });
    }
    const statusCode = err.statusCode && err.statusCode >= 400 ? err.statusCode : 500;
    app.log.error({ err }, "Unhandled server error");
    return reply.code(statusCode).send({
      error: {
        code: statusCode === 500 ? "INTERNAL_SERVER_ERROR" : "REQUEST_ERROR",
        message: statusCode === 500 ? "An unexpected internal error occurred" : err.message,
      },
    });
  });

  app.get("/api/v1/openapi.json", { schema: { hide: true } }, async () => {
    return app.swagger();
  });

  app.get("/api/v1/health", async () => {
    const stats = jobManager.getHealthStats();
    return {
      status: stats.solverBinaryAvailable ? "ok" : "degraded",
      ...stats,
      limits: {
        maxConcurrentJobs: config.maxConcurrentJobs,
        maxQueueDepth: config.maxQueueDepth,
        maxN: config.maxN,
        maxTimeLimitSec: config.maxTimeLimitSec,
        solveRateLimitMax: config.solveRateLimitMax,
        solveRateLimitWindowMs: config.solveRateLimitWindowMs,
      },
    };
  });

  registerSolveRoutes(app, { config, repo, jobManager, presetLoader, mdsCache, geoRouting, jobMatrixCache });
  registerJobsRoutes(app, { repo, jobManager, presetLoader, jobMatrixCache });
  registerPresetsRoutes(app, { config, presetLoader, mdsCache });
  registerGeoRoutes(app, { config, geoRouting });

  app.addHook("onClose", async () => {
    await jobManager.shutdown();
    db.close();
  });

  return { app, config, repo, jobManager, presetLoader, mdsCache, geoRouting, jobMatrixCache };
}
