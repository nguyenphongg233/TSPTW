import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Fastify from "fastify";
import {
  hasZodFastifySchemaValidationErrors,
  serializerCompiler,
  validatorCompiler,
} from "fastify-type-provider-zod";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SolverConfigSchema, type JobStatus } from "@tsptw/shared";
import { loadApiConfig, type ApiConfig } from "../src/config.js";
import { AuthRepository } from "../src/db/auth-repository.js";
import { openSqliteDatabase } from "../src/db/client.js";
import { JobRepository } from "../src/db/repository.js";
import { registerAuthMiddleware } from "../src/middleware/auth.js";
import { registerGeoRoutes } from "../src/routes/geo.js";
import { registerJobsRoutes } from "../src/routes/jobs.js";
import { registerSolveRoutes } from "../src/routes/solve.js";
import { AuthService, SESSION_COOKIE_NAME, sha256Hex } from "../src/services/auth-service.js";
import { GeoRoutingService, JobMatrixCache } from "../src/services/geo-routing.js";
import { ValidationError } from "../src/services/inp-validator.js";
import { JobManager, JobManagerError } from "../src/services/job-manager.js";
import { MdsCache } from "../src/services/mds-projector.js";
import { PresetLoader } from "../src/services/preset-loader.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../../..");
const SOLVER_BIN = path.join(REPO_ROOT, "build", "tsptw");
const SAMPLE_INP = path.join(REPO_ROOT, "data", "input", "n50_01.inp");

function makeStructuredPayload(n: number) {
  const nodes = Array.from({ length: n + 1 }, (_, i) => ({
    id: i,
    e: 0,
    l: i === 0 ? 0 : 10000,
    s: i === 0 ? 0 : 1,
    x: i * 10,
    y: (i % 5) * 10,
  }));
  return {
    kind: "structured" as const,
    label: `syn_${n}`,
    distanceMetric: "euclidean" as const,
    nodes,
  };
}

function currentYearMonth(): string {
  return new Date().toISOString().slice(0, 7);
}

function currentDayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

async function waitForTerminal(
  repo: JobRepository,
  jobId: string,
  timeoutMs = 8000,
): Promise<JobStatus> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const status = repo.getJobStatus(jobId);
    if (status && status !== "queued" && status !== "running") {
      return status;
    }
    await new Promise((r) => setTimeout(r, 30));
  }
  throw new Error(`Timed out waiting for job ${jobId}`);
}

function seedJobRow(
  repo: JobRepository,
  opts: {
    id?: string;
    userId?: string | null;
    guestIpHash?: string | null;
    status?: JobStatus;
    createdAt?: string;
  } = {},
): string {
  const id = opts.id ?? crypto.randomUUID();
  const cfg = SolverConfigSchema.parse({ solver: "heuristic", timeLimitSec: 0.2 });
  repo.createJob({
    id,
    solver: cfg.solver,
    inputKind: "structured",
    suite: null,
    instanceLabel: "seed",
    instanceHash: "seedhash",
    n: 2,
    config: cfg,
    coordinateSource: "explicit",
    customers: [{ id: 1, e: 0, l: 100, s: 5 }],
    coords: [
      { id: 0, x: 0, y: 0 },
      { id: 1, x: 1, y: 1 },
    ],
    userId: opts.userId ?? null,
    guestIpHash: opts.guestIpHash ?? null,
  });
  if (opts.status && opts.status !== "queued") {
    repo.markTerminal(id, opts.status, null);
  }
  return id;
}

describe("Priority 1: Plan enforcement, usage metering, job isolation, deletion & retention", () => {
  const tempDirs: string[] = [];
  const closers: Array<() => Promise<void> | void> = [];

  afterEach(async () => {
    vi.unstubAllGlobals();
    while (closers.length > 0) {
      const fn = closers.pop()!;
      await fn();
    }
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  async function createHarness(overrides: Partial<ApiConfig> = {}) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tsptw-p1-"));
    tempDirs.push(dir);
    const config = loadApiConfig({
      sqlitePath: path.join(dir, "p1.sqlite"),
      tempDir: dir,
      trustProxy: true,
      maxConcurrentJobs: 2,
      maxQueueDepth: 8,
      rateLimitMax: 500,
      solveRateLimitMax: 500,
      adminApiKey: "p1-admin-key",
      adminMaxTimeLimitSec: 60,
      maxTimeLimitSec: 60,
      osrmBaseUrl: "http://127.0.0.1:9",
      ...overrides,
    });

    const db = openSqliteDatabase(config.sqlitePath);
    const repo = new JobRepository(db, config.maxStoredJobs);
    const authRepo = new AuthRepository(db);
    authRepo.seedDefaultPlans();
    const authService = new AuthService(authRepo, config);
    const presetLoader = new PresetLoader(config.dataRoot);
    const mdsCache = new MdsCache(32);
    const geoRouting = new GeoRoutingService({
      osrmBaseUrl: config.osrmBaseUrl,
      osrmTimeoutMs: 500,
    });
    const jobMatrixCache = new JobMatrixCache(32);
    const finishedEvents: Array<{ jobId: string; status: JobStatus; cpuSeconds: number }> = [];

    const jobManager = new JobManager(repo, {
      solverBin: config.solverBin,
      tempDir: config.tempDir,
      maxConcurrentJobs: config.maxConcurrentJobs,
      maxQueueDepth: config.maxQueueDepth,
      onJobFinished: (info) => {
        finishedEvents.push(info);
        const owner = repo.getJobOwner(info.jobId);
        if (owner?.userId) {
          authRepo.incrementMonthlyUsage(owner.userId, currentYearMonth(), {
            cpuSeconds: info.cpuSeconds,
          });
        }
      },
    });

    const app = Fastify({ logger: false, trustProxy: config.trustProxy });
    app.setValidatorCompiler(validatorCompiler);
    app.setSerializerCompiler(serializerCompiler);
    registerAuthMiddleware(app, authService, config);

    app.setErrorHandler((err, _req, reply) => {
      if (err instanceof ValidationError) {
        return reply.code(err.statusCode).send({
          error: { code: err.code, message: err.message, details: err.details },
        });
      }
      if (err instanceof JobManagerError) {
        return reply.code(err.statusCode).send({
          error: { code: err.code, message: err.message },
        });
      }
      if (hasZodFastifySchemaValidationErrors(err)) {
        return reply.code(400).send({
          error: { code: "VALIDATION_ERROR", message: "Validation failed", details: err.validation },
        });
      }
      return reply.code(500).send({
        error: { code: "INTERNAL_SERVER_ERROR", message: err instanceof Error ? err.message : "err" },
      });
    });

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
    registerJobsRoutes(app, {
      repo,
      jobManager,
      presetLoader,
      jobMatrixCache,
      authService,
    });
    registerGeoRoutes(app, { config, geoRouting, authRepo, authService });

    closers.push(async () => {
      await jobManager.shutdown();
      await app.close();
      db.close();
    });

    return { dir, db, config, app, repo, authRepo, authService, jobManager, finishedEvents };
  }

  it("isolates job lists, deletes jobs with cascade, and prunes expired terminal jobs by plan retention", async () => {
    const { db, repo, authRepo } = await createHarness();
    const freeUser = authRepo.createUser({
      email: "free@example.com",
      passwordHash: null,
      displayName: "Free",
      planId: "free",
    });
    const proUser = authRepo.createUser({
      email: "pro@example.com",
      passwordHash: null,
      displayName: "Pro",
      planId: "pro",
    });

    const ipHashA = sha256Hex("10.0.0.1");
    const ipHashB = sha256Hex("10.0.0.2");

    const jFree = seedJobRow(repo, { userId: freeUser.id, status: "completed" });
    const jPro = seedJobRow(repo, { userId: proUser.id, status: "completed" });
    const jGuestA = seedJobRow(repo, { guestIpHash: ipHashA, status: "completed" });
    const jGuestB = seedJobRow(repo, { guestIpHash: ipHashB, status: "completed" });
    const jLegacy = seedJobRow(repo, { userId: null, guestIpHash: null, status: "completed" });
    const jRunningOld = seedJobRow(repo, { userId: freeUser.id, status: "running" });

    expect(repo.getJobOwner(jFree)).toEqual({ userId: freeUser.id, guestIpHash: null });
    expect(repo.getJobOwner(jGuestA)).toEqual({ userId: null, guestIpHash: ipHashA });
    expect(repo.getJobOwner("missing")).toBeNull();

    expect(repo.listJobs({ limit: 20, offset: 0, userId: freeUser.id }).items.map((j) => j.id).sort()).toEqual(
      [jFree, jRunningOld].sort(),
    );
    expect(
      repo.listJobs({ limit: 20, offset: 0, guestIpHash: ipHashA }).items.map((j) => j.id).sort(),
    ).toEqual([jGuestA, jLegacy].sort());
    expect(repo.listJobs({ limit: 20, offset: 0, includeAll: true }).total).toBe(6);

    repo.appendBestSolution(jFree, {
      seq: 1,
      iter: 1,
      elapsedMs: 10,
      travelCost: 50,
      completionTime: 55,
      waitingTime: 0,
      feasible: true,
      source: "init",
      destroyOp: null,
      repairOp: null,
      route: [1],
      finishTime: [55],
    });
    expect(repo.deleteJob(jFree)).toBe(true);
    expect(repo.deleteJob(jFree)).toBe(false);
    expect(repo.getJobById(jFree)).toBeNull();
    const childCount = db
      .prepare("SELECT COUNT(*) AS cnt FROM best_solutions WHERE job_id = ?")
      .get(jFree) as { cnt: number };
    expect(Number(childCount.cnt)).toBe(0);

    const jFreeOld = seedJobRow(repo, { userId: freeUser.id, status: "completed" });
    const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();
    db.prepare("UPDATE jobs SET created_at = ? WHERE id = ?").run(daysAgo(2), jGuestA);
    db.prepare("UPDATE jobs SET created_at = ? WHERE id = ?").run(daysAgo(0.5), jGuestB);
    db.prepare("UPDATE jobs SET created_at = ? WHERE id = ?").run(daysAgo(10), jFreeOld);
    db.prepare("UPDATE jobs SET created_at = ? WHERE id = ?").run(daysAgo(10), jPro);
    db.prepare("UPDATE jobs SET created_at = ? WHERE id = ?").run(daysAgo(40), jRunningOld);

    const pruned = repo.pruneExpiredJobsByRetention();
    expect(pruned).toBe(2);
    expect(repo.getJobStatus(jGuestA)).toBeNull();
    expect(repo.getJobStatus(jFreeOld)).toBeNull();
    expect(repo.getJobStatus(jGuestB)).toBe("completed");
    expect(repo.getJobStatus(jPro)).toBe("completed");
    expect(repo.getJobStatus(jRunningOld)).toBe("running");
  });

  it("enforces guest/free plan caps, allowed solvers, daily/monthly quotas, and admin bypass", async () => {
    const { app, authRepo, authService } = await createHarness();
    const { sessionToken: freeToken, user: freeUser } = await authService.register(
      { email: "quota-free@example.com", password: "password123", displayName: "Quota Free" },
      { ip: "10.1.0.1", userAgent: "vitest" },
    );
    const freeCookie = `${SESSION_COOKIE_NAME}=${freeToken}`;

    const guestSolverDenied = await app.inject({
      method: "POST",
      url: "/api/v1/solve",
      headers: { "x-forwarded-for": "198.51.100.1" },
      payload: {
        input: makeStructuredPayload(3),
        config: { solver: "ortools_gls", timeLimitSec: 0.5 },
      },
    });
    expect(guestSolverDenied.statusCode).toBe(403);
    expect(guestSolverDenied.json().error.code).toBe("PLAN_SOLVER_NOT_ALLOWED");

    const guestTimeDenied = await app.inject({
      method: "POST",
      url: "/api/v1/solve",
      headers: { "x-forwarded-for": "198.51.100.1" },
      payload: {
        input: makeStructuredPayload(3),
        config: { solver: "heuristic", timeLimitSec: 6 },
      },
    });
    expect(guestTimeDenied.statusCode).toBe(400);
    expect(guestTimeDenied.json().error.code).toBe("TIME_LIMIT_EXCEEDED");

    const guestMaxNDenied = await app.inject({
      method: "POST",
      url: "/api/v1/solve",
      headers: { "x-forwarded-for": "198.51.100.1" },
      payload: {
        input: makeStructuredPayload(105),
        config: { solver: "heuristic", timeLimitSec: 0.3 },
      },
    });
    expect(guestMaxNDenied.statusCode).toBe(403);
    expect(guestMaxNDenied.json().error.code).toBe("PLAN_MAX_N_EXCEEDED");
    expect(guestMaxNDenied.json().error.details).toMatchObject({ maxN: 100, actualN: 105, planId: "guest" });

    const freeMaxNOk = await app.inject({
      method: "POST",
      url: "/api/v1/solve",
      headers: { cookie: freeCookie },
      payload: {
        input: makeStructuredPayload(105),
        config: { solver: "heuristic", timeLimitSec: 0.2 },
      },
    });
    expect(freeMaxNOk.statusCode).toBe(202);
    expect(authRepo.getUserMonthlyUsage(freeUser.id, currentYearMonth()).solvesCount).toBe(1);

    for (let i = 0; i < 5; i++) {
      const okRes = await app.inject({
        method: "POST",
        url: "/api/v1/solve",
        headers: { "x-forwarded-for": "198.51.100.55" },
        payload: {
          input: makeStructuredPayload(2),
          config: { solver: "heuristic", timeLimitSec: 0.2 },
        },
      });
      expect(okRes.statusCode).toBe(202);
    }
    expect(authRepo.getGuestDailyUsage(sha256Hex("198.51.100.55"), currentDayKey())).toBe(5);

    const sixthGuest = await app.inject({
      method: "POST",
      url: "/api/v1/solve",
      headers: { "x-forwarded-for": "198.51.100.55" },
      payload: {
        input: makeStructuredPayload(2),
        config: { solver: "heuristic", timeLimitSec: 0.2 },
      },
    });
    expect(sixthGuest.statusCode).toBe(429);
    expect(sixthGuest.json().error.code).toBe("DAILY_SOLVE_LIMIT_EXCEEDED");

    const adminBypass = await app.inject({
      method: "POST",
      url: "/api/v1/solve",
      headers: {
        "x-forwarded-for": "198.51.100.55",
        "x-tsptw-admin-key": "p1-admin-key",
      },
      payload: {
        input: makeStructuredPayload(2),
        config: { solver: "heuristic", timeLimitSec: 0.2 },
      },
    });
    expect(adminBypass.statusCode).toBe(202);
    expect(authRepo.getGuestDailyUsage(sha256Hex("198.51.100.55"), currentDayKey())).toBe(5);

    authRepo.incrementMonthlyUsage(freeUser.id, currentYearMonth(), { solves: 29 });
    const freeQuotaHit = await app.inject({
      method: "POST",
      url: "/api/v1/solve",
      headers: { cookie: freeCookie },
      payload: {
        input: makeStructuredPayload(2),
        config: { solver: "heuristic", timeLimitSec: 0.2 },
      },
    });
    expect(freeQuotaHit.statusCode).toBe(429);
    expect(freeQuotaHit.json().error.code).toBe("MONTHLY_SOLVE_LIMIT_EXCEEDED");
  });

  it("blocks guest solve when allowGuestSolve=false", async () => {
    const { app } = await createHarness({ allowGuestSolve: false });
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/solve",
      payload: {
        input: makeStructuredPayload(2),
        config: { solver: "heuristic", timeLimitSec: 0.2 },
      },
    });
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe("GUEST_SOLVE_DISABLED");

    const adminRes = await app.inject({
      method: "POST",
      url: "/api/v1/solve",
      headers: { "x-tsptw-admin-key": "p1-admin-key" },
      payload: {
        input: makeStructuredPayload(2),
        config: { solver: "heuristic", timeLimitSec: 0.2 },
      },
    });
    expect(adminRes.statusCode).toBe(202);
  });

  it("enforces per-owner access control on job endpoints and DELETE /api/v1/jobs/:id", async () => {
    const { app, authService, repo } = await createHarness();
    const userA = await authService.register(
      { email: "a@example.com", password: "password123", displayName: "A" },
      { ip: "10.0.0.10", userAgent: "vitest" },
    );
    const userB = await authService.register(
      { email: "b@example.com", password: "password123", displayName: "B" },
      { ip: "10.0.0.11", userAgent: "vitest" },
    );
    const cookieA = `${SESSION_COOKIE_NAME}=${userA.sessionToken}`;
    const cookieB = `${SESSION_COOKIE_NAME}=${userB.sessionToken}`;

    const jobA = seedJobRow(repo, { userId: userA.user.id, status: "completed" });
    const jobGuestA = seedJobRow(repo, { guestIpHash: sha256Hex("203.0.113.1"), status: "completed" });

    expect((await app.inject({ method: "GET", url: `/api/v1/jobs/${jobA}`, headers: { cookie: cookieB } })).statusCode).toBe(403);
    expect((await app.inject({ method: "GET", url: `/api/v1/jobs/${jobA}/schedule`, headers: { cookie: cookieB } })).statusCode).toBe(403);
    expect((await app.inject({ method: "POST", url: `/api/v1/jobs/${jobA}/cancel`, headers: { cookie: cookieB } })).statusCode).toBe(403);
    expect((await app.inject({ method: "GET", url: `/api/v1/jobs/${jobA}/stream`, headers: { cookie: cookieB } })).statusCode).toBe(403);
    expect((await app.inject({ method: "DELETE", url: `/api/v1/jobs/${jobA}`, headers: { cookie: cookieB } })).statusCode).toBe(403);

    expect((await app.inject({ method: "GET", url: `/api/v1/jobs/${jobGuestA}`, headers: { "x-forwarded-for": "203.0.113.2" } })).statusCode).toBe(403);
    expect((await app.inject({ method: "GET", url: `/api/v1/jobs/${jobGuestA}`, headers: { "x-forwarded-for": "203.0.113.1" } })).statusCode).toBe(200);

    const listB = await app.inject({ method: "GET", url: "/api/v1/jobs", headers: { cookie: cookieB } });
    expect(listB.statusCode).toBe(200);
    expect(listB.json().total).toBe(0);

    const listAdmin = await app.inject({
      method: "GET",
      url: "/api/v1/jobs",
      headers: { "x-tsptw-admin-key": "p1-admin-key" },
    });
    expect(listAdmin.statusCode).toBe(200);
    expect(listAdmin.json().total).toBe(2);

    const delOk = await app.inject({
      method: "DELETE",
      url: `/api/v1/jobs/${jobA}`,
      headers: { cookie: cookieA },
    });
    expect(delOk.statusCode).toBe(200);
    expect(delOk.json()).toEqual({ ok: true, jobId: jobA });
    expect(repo.getJobOwner(jobA)).toBeNull();

    const delAgain = await app.inject({
      method: "DELETE",
      url: `/api/v1/jobs/${jobA}`,
      headers: { cookie: cookieA },
    });
    expect(delAgain.statusCode).toBe(404);
  });

  it("fires JobManager onJobFinished once and meters geo route usage", async () => {
    const { app, db, repo, authRepo, authService, jobManager, finishedEvents } = await createHarness({
      solverBin: SOLVER_BIN,
    });
    const user = await authService.register(
      { email: "meter@example.com", password: "password123", displayName: "Meter" },
      { ip: "10.2.0.1", userAgent: "vitest" },
    );
    const cookie = `${SESSION_COOKIE_NAME}=${user.sessionToken}`;

    const jobId = seedJobRow(repo, { userId: user.user.id });
    const cfg = SolverConfigSchema.parse({ solver: "heuristic", timeLimitSec: 0.2, seed: 42 });
    const rawInp = fs.readFileSync(SAMPLE_INP, "utf8");
    jobManager.enqueueJob({ jobId, config: cfg, presetFilePath: null, rawInpToWrite: rawInp });

    const finalStatus = await waitForTerminal(repo, jobId);
    expect(finalStatus).toBe("completed");
    await new Promise((r) => setTimeout(r, 100));

    const matching = finishedEvents.filter((e) => e.jobId === jobId);
    expect(matching).toHaveLength(1);
    expect(matching[0]!.status).toBe("completed");
    expect(matching[0]!.cpuSeconds).toBeGreaterThanOrEqual(0);
    expect(authRepo.getUserMonthlyUsage(user.user.id, currentYearMonth()).cpuSecondsUsed).toBeGreaterThanOrEqual(0);

    const geoUserRes = await app.inject({
      method: "POST",
      url: "/api/v1/geo/route",
      headers: { cookie },
      payload: {
        coords: [
          { x: 105.8542, y: 21.0285 },
          { x: 105.7835, y: 21.0368 },
        ],
      },
    });
    expect(geoUserRes.statusCode).toBe(200);
    expect(authRepo.getUserMonthlyUsage(user.user.id, currentYearMonth()).geoRoutesCount).toBe(1);

    const guestIp = "198.51.100.77";
    const geoGuestRes = await app.inject({
      method: "POST",
      url: "/api/v1/geo/route",
      headers: { "x-forwarded-for": guestIp },
      payload: {
        coords: [
          { x: 105.8542, y: 21.0285 },
          { x: 105.7835, y: 21.0368 },
        ],
      },
    });
    expect(geoGuestRes.statusCode).toBe(200);
    const guestRow = db
      .prepare("SELECT geo_routes_count FROM guest_usage_daily WHERE ip_hash = ? AND day_key = ?")
      .get(sha256Hex(guestIp), currentDayKey()) as { geo_routes_count: number } | undefined;
    expect(Number(guestRow?.geo_routes_count ?? 0)).toBe(1);
  });
});
