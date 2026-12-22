import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildServer, type BuiltServer } from "../src/server.js";

describe("Fastify v5 REST & SSE API routes", () => {
  let tmpDir: string;
  let server: BuiltServer;
  let baseUrl: string;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tsptw-api-routes-"));
    server = await buildServer({
      logger: false,
      config: {
        sqlitePath: path.join(tmpDir, "api.sqlite"),
        tempDir: tmpDir,
        maxConcurrentJobs: 2,
        maxQueueDepth: 4,
        rateLimitMax: 200,
      },
    });
    const addr = await server.app.listen({ port: 0, host: "127.0.0.1" });
    baseUrl = addr;
  });

  afterAll(async () => {
    await server.app.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("returns health, preset catalog, cached preset detail, and 404 on traversal", async () => {
    const healthRes = await server.app.inject({ method: "GET", url: "/api/v1/health" });
    expect(healthRes.statusCode).toBe(200);
    expect(healthRes.json().solverBinaryAvailable).toBe(true);

    const catalogRes = await server.app.inject({ method: "GET", url: "/api/v1/presets" });
    expect(catalogRes.statusCode).toBe(200);
    expect(catalogRes.json().totalInstances).toBeGreaterThan(50);

    const detailRes = await server.app.inject({
      method: "GET",
      url: "/api/v1/presets/generated/n50_01",
    });
    expect(detailRes.statusCode).toBe(200);
    const detail = detailRes.json();
    expect(detail.n).toBe(50);
    expect(detail.coordinateSource).toBe("mds");
    expect(detail.coords.length).toBe(51);

    const badRes = await server.app.inject({
      method: "GET",
      url: "/api/v1/presets/generated/..%2Fetc%2Fpasswd",
    });
    expect(badRes.statusCode).toBe(404);
    expect(badRes.json().error.code).toBe("PRESET_NOT_FOUND");
  });

  it("solves a preset, streams live SSE events, supports late-join replay, and lists history", async () => {
    const solveRes = await server.app.inject({
      method: "POST",
      url: "/api/v1/solve",
      payload: {
        input: { kind: "preset", suite: "generated", name: "n50_01" },
        config: { solver: "alns", timeLimitSec: 0.3, seed: 42, telemetryMs: 50 },
      },
    });
    expect(solveRes.statusCode).toBe(202);
    const { jobId, streamUrl, coordinateSource } = solveRes.json();
    expect(coordinateSource).toBe("mds");

    const sseResp = await fetch(`${baseUrl}${streamUrl}`);
    expect(sseResp.status).toBe(200);
    expect(sseResp.headers.get("content-type")).toContain("text/event-stream");
    const sseText = await sseResp.text();
    expect(sseText).toContain("event: init");
    expect(sseText).toContain("event: best_solution");
    expect(sseText).toContain("event: summary");

    const jobRes = await server.app.inject({ method: "GET", url: `/api/v1/jobs/${jobId}` });
    expect(jobRes.statusCode).toBe(200);
    const job = jobRes.json();
    expect(job.status).toBe("completed");
    expect(job.bestSolutions.length).toBeGreaterThanOrEqual(1);

    const replayResp = await fetch(`${baseUrl}${streamUrl}`, {
      headers: { "Last-Event-ID": String(job.bestSolutions.length) },
    });
    const replayText = await replayResp.text();
    expect(replayText).toContain("event: summary");
    expect(replayText).not.toContain("event: best_solution");

    const listRes = await server.app.inject({ method: "GET", url: "/api/v1/jobs?limit=10&offset=0" });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json().total).toBeGreaterThanOrEqual(1);
  });

  it("solves structured JSON input and enforces RFC 7807 validation errors", async () => {
    const structuredRes = await server.app.inject({
      method: "POST",
      url: "/api/v1/solve",
      payload: {
        input: {
          kind: "structured",
          label: "mini_coords",
          distanceMetric: "euclidean",
          nodes: [
            { id: 0, e: 0, l: 0, s: 0, x: 0, y: 0 },
            { id: 1, e: 0, l: 100, s: 5, x: 10, y: 0 },
            { id: 2, e: 5, l: 120, s: 5, x: 20, y: 5 },
          ],
        },
        config: { solver: "heuristic", timeLimitSec: 0.5 },
      },
    });
    expect(structuredRes.statusCode).toBe(202);
    expect(structuredRes.json().coordinateSource).toBe("explicit");

    const invalidRes = await server.app.inject({
      method: "POST",
      url: "/api/v1/solve",
      payload: {
        input: { kind: "raw_inp", content: "1\n50 40 5\n0 10\n10 0\n" },
      },
    });
    expect(invalidRes.statusCode).toBe(400);
    expect(invalidRes.json().error.code).toBe("INVALID_TIME_WINDOW");

    const missingJobRes = await server.app.inject({
      method: "GET",
      url: "/api/v1/jobs/does-not-exist",
    });
    expect(missingJobRes.statusCode).toBe(404);
    expect(missingJobRes.json().error.code).toBe("JOB_NOT_FOUND");
  });

  it("exposes OpenAPI 3.1.0 spec, Swagger UI docs, and O(N) job schedule endpoint", async () => {
    const openApiRes = await server.app.inject({
      method: "GET",
      url: "/api/v1/openapi.json",
    });
    expect(openApiRes.statusCode).toBe(200);
    const spec = openApiRes.json();
    expect(spec.openapi).toBe("3.1.0");
    expect(spec.paths).toHaveProperty("/api/v1/solve");

    const docsRes = await server.app.inject({
      method: "GET",
      url: "/api/docs/static/index.html",
    });
    expect(docsRes.statusCode).toBeLessThan(500);

    const solveRes = await server.app.inject({
      method: "POST",
      url: "/api/v1/solve",
      payload: {
        input: { kind: "preset", suite: "generated", name: "n50_01" },
        config: { solver: "heuristic", timeLimitSec: 0.5, seed: 42 },
      },
    });
    expect(solveRes.statusCode).toBe(202);
    const { jobId, streamUrl } = solveRes.json();

    const sseResp = await fetch(`${baseUrl}${streamUrl}`);
    expect(sseResp.status).toBe(200);
    await sseResp.text();

    const scheduleRes = await server.app.inject({
      method: "GET",
      url: `/api/v1/jobs/${jobId}/schedule`,
    });
    expect(scheduleRes.statusCode).toBe(200);
    const schedule = scheduleRes.json();
    expect(schedule.jobId).toBe(jobId);
    expect(schedule.stops).toHaveLength(50);
    expect(schedule.stops[0].order).toBe(1);
    expect(schedule.stops[49].order).toBe(50);
    expect(schedule.stops[0]).toMatchObject({
      order: 1,
      customerId: expect.any(Number),
      e: expect.any(Number),
      l: expect.any(Number),
      s: expect.any(Number),
      arrival: expect.any(Number),
      wait: expect.any(Number),
      start: expect.any(Number),
      finish: expect.any(Number),
      slack: expect.any(Number),
    });

    const missingSeqRes = await server.app.inject({
      method: "GET",
      url: `/api/v1/jobs/${jobId}/schedule?seq=9999`,
    });
    expect(missingSeqRes.statusCode).toBe(404);
    expect(missingSeqRes.json().error.code).toBe("SNAPSHOT_NOT_FOUND");
  });

  it("enforces guest <=10s timeLimitSec cap, per-IP solve rate limit, trustProxy, and CORS wildcards", async () => {
    const guardedDir = fs.mkdtempSync(path.join(os.tmpdir(), "tsptw-guard-test-"));
    const guarded = await buildServer({
      logger: false,
      config: {
        sqlitePath: path.join(guardedDir, "guard.sqlite"),
        tempDir: guardedDir,
        corsOrigin: "https://*.vercel.app",
        trustProxy: true,
        maxConcurrentJobs: 1,
        maxQueueDepth: 4,
        maxTimeLimitSec: 10,
        adminApiKey: "super-secret-admin-key",
        adminMaxTimeLimitSec: 60,
        solveRateLimitMax: 3,
        solveRateLimitWindowMs: 60_000,
        rateLimitMax: 50,
      },
    });

    try {
      const healthRes = await guarded.app.inject({ method: "GET", url: "/api/v1/health" });
      expect(healthRes.statusCode).toBe(200);
      expect(healthRes.json().limits).toMatchObject({
        maxConcurrentJobs: 1,
        maxQueueDepth: 4,
        maxTimeLimitSec: 10,
        solveRateLimitMax: 3,
      });

      const overCapRes = await guarded.app.inject({
        method: "POST",
        url: "/api/v1/solve",
        headers: { "x-forwarded-for": "198.51.100.10" },
        payload: {
          input: { kind: "preset", suite: "generated", name: "n50_01" },
          config: { solver: "heuristic", timeLimitSec: 15 },
        },
      });
      expect(overCapRes.statusCode).toBe(400);
      expect(overCapRes.json().error.code).toBe("TIME_LIMIT_EXCEEDED");

      const firstOk = await guarded.app.inject({
        method: "POST",
        url: "/api/v1/solve",
        headers: { "x-forwarded-for": "198.51.100.10" },
        payload: {
          input: { kind: "preset", suite: "generated", name: "n50_01" },
          config: { solver: "heuristic", timeLimitSec: 1 },
        },
      });
      expect(firstOk.statusCode).toBe(202);

      const secondOkWithAdmin = await guarded.app.inject({
        method: "POST",
        url: "/api/v1/solve",
        headers: {
          "x-forwarded-for": "198.51.100.10",
          "x-tsptw-admin-key": "super-secret-admin-key",
        },
        payload: {
          input: { kind: "preset", suite: "generated", name: "n50_01" },
          config: { solver: "heuristic", timeLimitSec: 12 },
        },
      });
      expect(secondOkWithAdmin.statusCode).toBe(202);

      // 4th POST /api/v1/solve from the same IP exceeds solveRateLimitMax: 3 -> HTTP 429
      const throttledRes = await guarded.app.inject({
        method: "POST",
        url: "/api/v1/solve",
        headers: { "x-forwarded-for": "198.51.100.10" },
        payload: {
          input: { kind: "preset", suite: "generated", name: "n50_01" },
          config: { solver: "heuristic", timeLimitSec: 1 },
        },
      });
      expect(throttledRes.statusCode).toBe(429);
      expect(throttledRes.json().error.code).toBe("RATE_LIMIT_EXCEEDED");

      // Different visitor IP is unaffected by first IP's solve rate limit
      const otherIpRes = await guarded.app.inject({
        method: "POST",
        url: "/api/v1/solve",
        headers: { "x-forwarded-for": "203.0.113.20" },
        payload: {
          input: { kind: "preset", suite: "generated", name: "n50_01" },
          config: { solver: "heuristic", timeLimitSec: 1 },
        },
      });
      expect(otherIpRes.statusCode).toBe(202);

      // Read endpoints remain available for the solve-throttled IP
      const readAllowed = await guarded.app.inject({
        method: "GET",
        url: "/api/v1/health",
        headers: { "x-forwarded-for": "198.51.100.10" },
      });
      expect(readAllowed.statusCode).toBe(200);

      // CORS wildcard check for Vercel preview URLs + credentials/PATCH/Authorization
      const allowedCors = await guarded.app.inject({
        method: "OPTIONS",
        url: "/api/v1/health",
        headers: {
          origin: "https://tsptw-git-main.vercel.app",
          "access-control-request-method": "PATCH",
          "access-control-request-headers": "authorization,content-type",
        },
      });
      expect(allowedCors.headers["access-control-allow-origin"]).toBe(
        "https://tsptw-git-main.vercel.app",
      );
      expect(allowedCors.headers["access-control-allow-credentials"]).toBe("true");
      expect(String(allowedCors.headers["access-control-allow-methods"])).toContain("PATCH");
      expect(String(allowedCors.headers["access-control-allow-headers"]).toLowerCase()).toContain(
        "authorization",
      );

      const blockedCors = await guarded.app.inject({
        method: "OPTIONS",
        url: "/api/v1/health",
        headers: {
          origin: "https://attacker.example.com",
          "access-control-request-method": "GET",
        },
      });
      expect(blockedCors.headers["access-control-allow-origin"]).toBeUndefined();

      // SSE CORS check: allowed Origin receives credentials+origin; untrusted Origin is NOT reflected
      const sseJobId = firstOk.json().jobId as string;
      const guardedUrl = await guarded.app.listen({ port: 0, host: "127.0.0.1" });
      const sseAllowed = await fetch(`${guardedUrl}/api/v1/jobs/${sseJobId}/stream`, {
        headers: {
          origin: "https://tsptw-git-main.vercel.app",
          "x-forwarded-for": "198.51.100.10",
        },
      });
      expect(sseAllowed.headers.get("access-control-allow-origin")).toBe(
        "https://tsptw-git-main.vercel.app",
      );
      expect(sseAllowed.headers.get("access-control-allow-credentials")).toBe("true");
      await sseAllowed.text();

      const sseBlocked = await fetch(`${guardedUrl}/api/v1/jobs/${sseJobId}/stream`, {
        headers: {
          origin: "https://attacker.example.com",
          "x-forwarded-for": "198.51.100.10",
        },
      });
      expect(sseBlocked.headers.get("access-control-allow-origin")).toBeNull();
      expect(sseBlocked.headers.get("access-control-allow-credentials")).toBeNull();
      await sseBlocked.text();
    } finally {
      await guarded.app.close();
      fs.rmSync(guardedDir, { recursive: true, force: true });
    }
  });
});
