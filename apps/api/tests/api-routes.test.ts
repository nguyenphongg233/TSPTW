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
});
