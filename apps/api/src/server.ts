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
import { AuthRepository } from "./db/auth-repository.js";
import { JobRepository } from "./db/repository.js";
import { registerAuthMiddleware, resolveAllowedOrigins } from "./middleware/auth.js";
import { registerAdminRoutes } from "./routes/admin.js";
import { registerApiKeysRoutes } from "./routes/api-keys.js";
import { registerAuthRoutes } from "./routes/auth.js";
import { registerGeoRoutes } from "./routes/geo.js";
import { registerJobsRoutes } from "./routes/jobs.js";
import { registerPresetsRoutes } from "./routes/presets.js";
import { registerProjectsRoutes } from "./routes/projects.js";
import { registerSharesRoutes } from "./routes/shares.js";
import { registerSolveRoutes } from "./routes/solve.js";
import { registerSubscriptionsRoutes } from "./routes/subscriptions.js";
import { AuthService, type GoogleOAuthFetcher } from "./services/auth-service.js";
import { GeoRoutingService, JobMatrixCache } from "./services/geo-routing.js";
import { ValidationError } from "./services/inp-validator.js";
import { JobManager, JobManagerError } from "./services/job-manager.js";
import { createMailer } from "./services/mailer.js";
import { MdsCache } from "./services/mds-projector.js";
import { PresetLoader } from "./services/preset-loader.js";

export interface BuildServerOptions {
  config?: Partial<ApiConfig>;
  logger?: boolean;
  watchdogGraceMs?: number;
  killGraceMs?: number;
  googleFetcher?: GoogleOAuthFetcher;
}

export interface BuiltServer {
  app: FastifyInstance;
  config: ApiConfig;
  repo: JobRepository;
  authRepo: AuthRepository;
  authService: AuthService;
  jobManager: JobManager;
  presetLoader: PresetLoader;
  mdsCache: MdsCache;
  geoRouting: GeoRoutingService;
  jobMatrixCache: JobMatrixCache;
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
    origin: resolveAllowedOrigins(config.corsOrigin),
    credentials: true,
    methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "Last-Event-ID", "x-tsptw-admin-key"],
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

  app.addHook("onSend", async (_req, reply, payload) => {
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("X-Frame-Options", "DENY");
    reply.header("Referrer-Policy", "strict-origin-when-cross-origin");
    reply.header("Permissions-Policy", "camera=(), microphone=(), geolocation=(self)");
    if (config.cookieSecure) {
      reply.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    }
    return payload;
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
  const authRepo = new AuthRepository(db);
  authRepo.seedDefaultPlans();
  repo.pruneExpiredJobsByRetention();
  const retentionTimer = setInterval(() => {
    try {
      repo.pruneExpiredJobsByRetention();
    } catch (err) {
      app.log.warn({ err }, "Periodic job retention cleanup failed");
    }
  }, 6 * 60 * 60 * 1000);
  retentionTimer.unref();
  const mailer = createMailer(config, app.log);
  const authService = new AuthService(authRepo, config, {
    googleFetcher: options.googleFetcher,
    mailer,
  });
  await authService.seedAdminIfConfigured();
  registerAuthMiddleware(app, authService, config);
  const presetLoader = new PresetLoader(config.dataRoot);
  const mdsCache = new MdsCache(256);
  const geoRouting = new GeoRoutingService({
    osrmBaseUrl: config.osrmBaseUrl,
    osrmTimeoutMs: config.osrmTimeoutMs,
    nominatimBaseUrl: config.nominatimBaseUrl,
    nominatimTimeoutMs: config.nominatimTimeoutMs,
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
    onJobFinished: ({ jobId, cpuSeconds }) => {
      if (cpuSeconds <= 0) return;
      const owner = repo.getJobOwner(jobId);
      if (!owner?.userId) return;
      const yearMonth = new Date().toISOString().slice(0, 7);
      authRepo.incrementMonthlyUsage(owner.userId, yearMonth, { cpuSeconds });
    },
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
    const limits = jobManager.getLimits();
    return {
      status: stats.solverBinaryAvailable ? "ok" : "degraded",
      ...stats,
      limits: {
        maxConcurrentJobs: limits.maxConcurrentJobs,
        maxQueueDepth: limits.maxQueueDepth,
        acceptingNewJobs: limits.acceptingNewJobs,
        maxN: config.maxN,
        maxTimeLimitSec: config.maxTimeLimitSec,
        solveRateLimitMax: config.solveRateLimitMax,
        solveRateLimitWindowMs: config.solveRateLimitWindowMs,
      },
    };
  });

  registerAuthRoutes(app, { config, authService });
  registerApiKeysRoutes(app, { authService });
  registerSubscriptionsRoutes(app, { authService, config });
  registerAdminRoutes(app, { authService, authRepo, jobManager, repo, config });
  registerSolveRoutes(app, {
    config,
    repo,
    jobManager,
    presetLoader,
    mdsCache,
    geoRouting,
    jobMatrixCache,
    authRepo,
    authService,
  });
  registerJobsRoutes(app, { repo, jobManager, presetLoader, jobMatrixCache, authService });
  registerPresetsRoutes(app, { config, presetLoader, mdsCache });
  registerProjectsRoutes(app, { authRepo });
  registerSharesRoutes(app, { repo, authRepo });
  registerGeoRoutes(app, { config, geoRouting, authRepo, authService });

  app.addHook("onClose", async () => {
    clearInterval(retentionTimer);
    await jobManager.shutdown();
    db.close();
  });

  return {
    app,
    config,
    repo,
    authRepo,
    authService,
    jobManager,
    presetLoader,
    mdsCache,
    geoRouting,
    jobMatrixCache,
  };
}
