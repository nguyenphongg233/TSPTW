import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import {
  hasZodFastifySchemaValidationErrors,
  serializerCompiler,
  validatorCompiler,
} from "fastify-type-provider-zod";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadApiConfig } from "../src/config.js";
import { AuthRepository } from "../src/db/auth-repository.js";
import { openSqliteDatabase } from "../src/db/client.js";
import { JobRepository } from "../src/db/repository.js";
import { registerAuthMiddleware } from "../src/middleware/auth.js";
import { registerProjectsRoutes } from "../src/routes/projects.js";
import { registerSharesRoutes } from "../src/routes/shares.js";
import { AuthService, sha256Hex } from "../src/services/auth-service.js";
import { ValidationError } from "../src/services/inp-validator.js";

describe("Projects and Route Shares API routes", () => {
  let tmpDir: string;
  let dbPath: string;
  let app: FastifyInstance;
  let authRepo: AuthRepository;
  let repo: JobRepository;
  let dbClose: () => void;

  let userASid: string;
  let userAId: string;
  let userAEmail: string;
  let userBSid: string;
  let userBId: string;
  let adminSid: string;
  let adminId: string;

  const sampleInstanceJson = JSON.stringify({
    kind: "structured",
    nodes: [
      { id: 0, x: 105.8, y: 21.0, e: 0, l: 1000, s: 0 },
      { id: 1, x: 105.81, y: 21.01, e: 10, l: 500, s: 15 },
    ],
    distanceMetric: "haversine",
  });

  function createSessionCookie(userId: string): string {
    const rawToken = crypto.randomBytes(24).toString("hex");
    authRepo.createSession({
      tokenHash: sha256Hex(rawToken),
      userId,
      expiresAt: new Date(Date.now() + 24 * 3600_000).toISOString(),
      ip: "127.0.0.1",
      userAgent: "vitest",
    });
    return `tsptw_sid=${rawToken}`;
  }

  function seedCompletedJob(jobId: string, ownerUserId: string): void {
    repo.createJob({
      id: jobId,
      solver: "alns",
      inputKind: "structured",
      suite: null,
      instanceLabel: "Hanoi Morning Dispatch",
      instanceHash: sha256Hex(jobId),
      n: 2,
      config: {
        solver: "alns",
        ignoreTimeWindows: false,
        timeLimitSec: 5,
        seed: 99,
        telemetryMs: 100,
        elitePoolSize: 20,
        candidateListSize: 24,
        initialTemp: 1000,
        coolingRate: 0.9995,
        minDestroyRatio: 0.02,
        maxDestroyRatio: 0.15,
        eliteRestartProb: 0.3,
        useLocalSearch: true,
        useAdaptiveWeights: true,
        useElitePool: true,
        enablePartitionCrossover: true,
        enableRandomRemoval: true,
        enableSegmentRemoval: true,
        enableRelatedRemoval: true,
        enableEliteEdgeRemoval: true,
        enableGreedyInsertion: true,
        enableTwoRegret: true,
        enableThreeRegret: true,
      },
      coordinateSource: "geo",
      customers: [
        { id: 1, e: 100, l: 500, s: 20 },
        { id: 2, e: 250, l: 900, s: 30 },
      ],
      coords: [
        { id: 0, x: 105.85, y: 21.02 },
        { id: 1, x: 105.86, y: 21.03 },
        { id: 2, x: 105.87, y: 21.04 },
      ],
      userId: ownerUserId,
      guestIpHash: sha256Hex("127.0.0.1"),
    });

    repo.appendBestSolution(jobId, {
      seq: 1,
      iter: 50,
      elapsedMs: 120,
      travelCost: 420,
      completionTime: 360,
      waitingTime: 10,
      feasible: true,
      source: "alns",
      destroyOp: "random",
      repairOp: "greedy",
      route: [1, 2],
      finishTime: [140, 360],
    });

    repo.appendTelemetryBatch(jobId, [
      {
        v: 1,
        type: "telemetry",
        iter: 50,
        elapsedMs: 120,
        bestCost: 420,
        bestFeasible: true,
        currCost: 450,
        currFeasible: true,
        temp: 500,
        itersPerSec: 400,
        acceptedMoves: 10,
        rejectedMoves: 40,
        destroyWeights: [1],
        repairWeights: [1],
      },
    ]);

    repo.completeWithSummary(jobId, "completed", {
      v: 1,
      type: "summary",
      status: "completed",
      feasible: true,
      totalIters: 50,
      totalMs: 120,
      timeToBestMs: 120,
      bestSolution: {
        seq: 1,
        iter: 50,
        elapsedMs: 120,
        travelCost: 420,
        completionTime: 360,
        waitingTime: 10,
        feasible: true,
        source: "alns",
        destroyOp: "random",
        repairOp: "greedy",
        route: [1, 2],
        finishTime: [140, 360],
      },
    });
  }

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tsptw-projects-shares-"));
    dbPath = path.join(tmpDir, "test.sqlite");

    const config = loadApiConfig({
      sqlitePath: dbPath,
      tempDir: tmpDir,
      cookieSecret: "test-cookie-secret-32-bytes-minimum",
      cookieSecure: false,
    });

    const db = openSqliteDatabase(dbPath);
    dbClose = () => db.close();
    repo = new JobRepository(db, config.maxStoredJobs);
    authRepo = new AuthRepository(db);
    authRepo.seedDefaultPlans();
    const authService = new AuthService(authRepo, config);

    app = Fastify({ logger: false });
    app.setValidatorCompiler(validatorCompiler);
    app.setSerializerCompiler(serializerCompiler);

    await app.register(rateLimit, {
      max: 1000,
      timeWindow: 60_000,
      keyGenerator: (req) => req.ip,
    });

    registerAuthMiddleware(app, authService, config);

    app.setErrorHandler((err: FastifyError, _req, reply) => {
      if (err instanceof ValidationError) {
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
      return reply.code(err.statusCode ?? 500).send({
        error: {
          code: "ERROR",
          message: err.message,
        },
      });
    });

    registerProjectsRoutes(app, { authRepo });
    registerSharesRoutes(app, { repo, authRepo });
    await app.ready();

    userAEmail = "alice-projects@example.com";
    const userA = authRepo.createUser({
      email: userAEmail,
      passwordHash: null,
      displayName: "Alice",
      role: "user",
      planId: "free",
      status: "active",
    });
    userAId = userA.id;
    userASid = createSessionCookie(userA.id);

    const userB = authRepo.createUser({
      email: "bob-projects@example.com",
      passwordHash: null,
      displayName: "Bob",
      role: "user",
      planId: "free",
      status: "active",
    });
    userBId = userB.id;
    userBSid = createSessionCookie(userB.id);

    const admin = authRepo.createUser({
      email: "admin-projects@example.com",
      passwordHash: null,
      displayName: "Admin",
      role: "admin",
      planId: "enterprise",
      status: "active",
    });
    adminId = admin.id;
    adminSid = createSessionCookie(admin.id);
  });

  afterAll(async () => {
    await app.close();
    dbClose();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("requires authentication on all project routes", async () => {
    const res = await app.inject({ method: "GET", url: "/api/v1/projects" });
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe("AUTH_REQUIRED");
  });

  it("supports project CRUD, duplicate, cross-user isolation, and plan cap enforcement", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: "/api/v1/projects",
      headers: { cookie: userASid },
      payload: {
        name: "North Depot",
        description: "Initial morning plan",
        coordinateSource: "geo",
        n: 1,
        tags: ["hanoi", "morning"],
        instanceJson: sampleInstanceJson,
        configJson: JSON.stringify({ solver: "alns", timeLimitSec: 5 }),
      },
    });
    expect(createRes.statusCode).toBe(201);
    expect(createRes.headers["cache-control"]).toBe("no-store");
    const created = createRes.json();
    expect(created.name).toBe("North Depot");
    expect(created.userId).toBe(userAId);
    expect(created.tags).toEqual(["hanoi", "morning"]);

    const listRes = await app.inject({
      method: "GET",
      url: "/api/v1/projects",
      headers: { cookie: userASid },
    });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.headers["cache-control"]).toBe("no-store");
    expect(listRes.json().items).toHaveLength(1);

    const getRes = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${created.id}`,
      headers: { cookie: userASid },
    });
    expect(getRes.statusCode).toBe(200);
    expect(getRes.json().id).toBe(created.id);

    const bobGetRes = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${created.id}`,
      headers: { cookie: userBSid },
    });
    expect(bobGetRes.statusCode).toBe(404);
    expect(bobGetRes.json().error.code).toBe("PROJECT_NOT_FOUND");

    const bobPatchRes = await app.inject({
      method: "PATCH",
      url: `/api/v1/projects/${created.id}`,
      headers: { cookie: userBSid },
      payload: { name: "Hijacked" },
    });
    expect(bobPatchRes.statusCode).toBe(404);

    const bobDupRes = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${created.id}/duplicate`,
      headers: { cookie: userBSid },
    });
    expect(bobDupRes.statusCode).toBe(404);

    const bobDelRes = await app.inject({
      method: "DELETE",
      url: `/api/v1/projects/${created.id}`,
      headers: { cookie: userBSid },
    });
    expect(bobDelRes.statusCode).toBe(404);

    const patchRes = await app.inject({
      method: "PATCH",
      url: `/api/v1/projects/${created.id}`,
      headers: { cookie: userASid },
      payload: { name: "North Depot v2", tags: ["updated"] },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json().name).toBe("North Depot v2");
    expect(patchRes.json().tags).toEqual(["updated"]);

    const dupRes = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${created.id}/duplicate`,
      headers: { cookie: userASid },
    });
    expect(dupRes.statusCode).toBe(201);
    const duplicated = dupRes.json();
    expect(duplicated.id).not.toBe(created.id);
    expect(duplicated.name).toBe("North Depot v2 (Copy)");
    expect(duplicated.instanceJson).toBe(sampleInstanceJson);

    for (let i = 0; i < 3; i++) {
      const extraRes = await app.inject({
        method: "POST",
        url: "/api/v1/projects",
        headers: { cookie: userASid },
        payload: {
          name: `Extra ${i + 1}`,
          coordinateSource: "mds",
          n: 10,
          instanceJson: "{}",
        },
      });
      expect(extraRes.statusCode).toBe(201);
    }

    const overCapRes = await app.inject({
      method: "POST",
      url: "/api/v1/projects",
      headers: { cookie: userASid },
      payload: {
        name: "Sixth Project",
        coordinateSource: "mds",
        n: 10,
        instanceJson: "{}",
      },
    });
    expect(overCapRes.statusCode).toBe(403);
    expect(overCapRes.json().error.code).toBe("PROJECT_LIMIT_EXCEEDED");

    const dupOverCapRes = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${created.id}/duplicate`,
      headers: { cookie: userASid },
    });
    expect(dupOverCapRes.statusCode).toBe(403);
    expect(dupOverCapRes.json().error.code).toBe("PROJECT_LIMIT_EXCEEDED");

    const deleteRes = await app.inject({
      method: "DELETE",
      url: `/api/v1/projects/${duplicated.id}`,
      headers: { cookie: userASid },
    });
    expect(deleteRes.statusCode).toBe(200);
    expect(deleteRes.json()).toEqual({ ok: true });

    const missingAfterDelete = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${duplicated.id}`,
      headers: { cookie: userASid },
    });
    expect(missingAfterDelete.statusCode).toBe(404);
  });

  it("enforces ownership, sanitizes public responses, tracks views, revokes, and blocks expired shares", async () => {
    const jobId = "job-share-test-1";
    seedCompletedJob(jobId, userAId);

    const missingJobShare = await app.inject({
      method: "POST",
      url: "/api/v1/jobs/does-not-exist/share",
      headers: { cookie: userASid },
      payload: { label: "Missing" },
    });
    expect(missingJobShare.statusCode).toBe(404);
    expect(missingJobShare.json().error.code).toBe("JOB_NOT_FOUND");

    const nonOwnerShare = await app.inject({
      method: "POST",
      url: `/api/v1/jobs/${jobId}/share`,
      headers: { cookie: userBSid },
      payload: { label: "Unauthorized" },
    });
    expect(nonOwnerShare.statusCode).toBe(403);
    expect(nonOwnerShare.json().error.code).toBe("FORBIDDEN");

    const createShareRes = await app.inject({
      method: "POST",
      url: `/api/v1/jobs/${jobId}/share`,
      headers: { cookie: userASid },
      payload: { label: "Driver Shift A", ttlHours: 24 },
    });
    expect(createShareRes.statusCode).toBe(201);
    expect(createShareRes.headers["cache-control"]).toBe("no-store");
    const createdShare = createShareRes.json();
    expect(createdShare.token).toMatch(/^[0-9a-f]{48}$/);
    expect(createdShare.sharePath).toBe(`/share/${createdShare.token}`);
    expect(createdShare.share.label).toBe("Driver Shift A");
    expect(createdShare.share.viewCount).toBe(0);

    const adminShareRes = await app.inject({
      method: "POST",
      url: `/api/v1/jobs/${jobId}/share`,
      headers: { cookie: adminSid },
      payload: { label: "Admin Support Link", ttlHours: 12 },
    });
    expect(adminShareRes.statusCode).toBe(201);

    const publicRes1 = await app.inject({
      method: "GET",
      url: `/api/v1/public/share/${createdShare.token}`,
    });
    expect(publicRes1.statusCode).toBe(200);
    const publicText = publicRes1.body;
    expect(publicText).not.toContain(userAId);
    expect(publicText).not.toContain(userAEmail);
    expect(publicText).not.toContain(adminId);
    expect(publicText).not.toContain("guestIpHash");
    expect(publicText).not.toContain("telemetry");
    expect(publicText).not.toContain("config");

    const publicBody = publicRes1.json();
    expect(publicBody).toMatchObject({
      shareId: createdShare.share.id,
      label: "Driver Shift A",
      instanceLabel: "Hanoi Morning Dispatch",
      coordinateSource: "geo",
      feasible: true,
      travelCost: 420,
    });
    expect(publicBody.stops).toEqual([
      {
        order: 0,
        customerId: 0,
        name: null,
        x: 105.85,
        y: 21.02,
        e: 0,
        l: 0,
        s: 0,
        arrival: 0,
        finish: 0,
      },
      {
        order: 1,
        customerId: 1,
        name: null,
        x: 105.86,
        y: 21.03,
        e: 100,
        l: 500,
        s: 20,
        arrival: 120,
        finish: 140,
      },
      {
        order: 2,
        customerId: 2,
        name: null,
        x: 105.87,
        y: 21.04,
        e: 250,
        l: 900,
        s: 30,
        arrival: 330,
        finish: 360,
      },
    ]);

    const publicRes2 = await app.inject({
      method: "GET",
      url: `/api/v1/public/share/${createdShare.token}`,
    });
    expect(publicRes2.statusCode).toBe(200);

    const listSharesRes = await app.inject({
      method: "GET",
      url: "/api/v1/shares",
      headers: { cookie: userASid },
    });
    expect(listSharesRes.statusCode).toBe(200);
    expect(listSharesRes.headers["cache-control"]).toBe("no-store");
    const foundShare = listSharesRes
      .json()
      .items.find((s: { id: string }) => s.id === createdShare.share.id);
    expect(foundShare).toBeDefined();
    expect(foundShare.viewCount).toBe(2);

    const bobRevokeRes = await app.inject({
      method: "DELETE",
      url: `/api/v1/shares/${createdShare.share.id}`,
      headers: { cookie: userBSid },
    });
    expect(bobRevokeRes.statusCode).toBe(404);
    expect(bobRevokeRes.json().error.code).toBe("SHARE_NOT_FOUND");

    const revokeRes = await app.inject({
      method: "DELETE",
      url: `/api/v1/shares/${createdShare.share.id}`,
      headers: { cookie: userASid },
    });
    expect(revokeRes.statusCode).toBe(200);
    expect(revokeRes.json()).toEqual({ ok: true });

    const revokedReadRes = await app.inject({
      method: "GET",
      url: `/api/v1/public/share/${createdShare.token}`,
    });
    expect(revokedReadRes.statusCode).toBe(404);
    expect(revokedReadRes.json().error.code).toBe("SHARE_NOT_FOUND_OR_EXPIRED");

    const expiredToken = crypto.randomBytes(24).toString("hex");
    authRepo.createRouteShare({
      id: crypto.randomUUID(),
      tokenHash: sha256Hex(expiredToken),
      jobId,
      userId: userAId,
      label: "Expired Link",
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
    });

    const expiredReadRes = await app.inject({
      method: "GET",
      url: `/api/v1/public/share/${expiredToken}`,
    });
    expect(expiredReadRes.statusCode).toBe(404);
    expect(expiredReadRes.json().error.code).toBe("SHARE_NOT_FOUND_OR_EXPIRED");

    expect(userBId).toBeTruthy();
  });
});
