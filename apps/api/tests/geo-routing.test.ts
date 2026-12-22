import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { buildServer, type BuiltServer } from "../src/server.js";
import { GeoPresetDetailSchema } from "@tsptw/shared";
import { getGeoPreset, listGeoPresets } from "../src/services/geo-presets.js";
import {
  computeHaversineMatrix,
  GeoRoutingService,
  haversineDistanceMeters,
} from "../src/services/geo-routing.js";

describe("Geo Routing & Vietnam Presets", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("computes realistic Haversine distances and symmetric road travel-time matrices", () => {
    // Hoan Kiem -> Cau Giay (~6.2 km straight line)
    const dist = haversineDistanceMeters(105.8542, 21.0285, 105.7835, 21.0368);
    expect(dist).toBeGreaterThan(6_000);
    expect(dist).toBeLessThan(8_500);

    const matrix = computeHaversineMatrix(
      [
        { x: 105.8542, y: 21.0285 },
        { x: 105.7835, y: 21.0368 },
      ],
      { speedKmh: 30, circuity: 1.3 },
    );
    expect(matrix[0]![0]).toBe(0);
    expect(matrix[1]![1]).toBe(0);
    expect(matrix[0]![1]).toBe(matrix[1]![0]);
    expect(matrix[0]![1]).toBeGreaterThan(900);
    expect(matrix[0]![1]).toBeLessThan(1_500);
  });

  it("parses asymmetric OSRM tables, patches null cells, caches hits, and falls back on timeout/errors", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          code: "Ok",
          durations: [
            [0, 312.4, null],
            [405.2, 0, 180.7],
            [295.0, 190.1, 0],
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const service = new GeoRoutingService({
      osrmBaseUrl: "https://osrm.example.test",
      osrmTimeoutMs: 2000,
    });
    const coords = [
      { x: 105.8542, y: 21.0285 },
      { x: 105.849, y: 21.0288 },
      { x: 105.8265, y: 21.0418 },
    ];

    const res1 = await service.computeTravelMatrix(coords, "osrm");
    expect(res1.provider).toBe("osrm");
    expect(res1.matrix[0]![1]).toBe(312);
    expect(res1.matrix[1]![0]).toBe(405);
    expect(res1.matrix[0]![2]).toBeGreaterThan(0);
    expect(res1.fallbackReason).toContain("Patched 1 unreachable");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // LRU cache hit should skip fetch
    const resCached = await service.computeTravelMatrix(coords, "osrm");
    expect(resCached.provider).toBe("osrm");
    expect(resCached.matrix).toEqual(res1.matrix);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Network/HTTP error should gracefully fall back to Haversine
    fetchMock.mockRejectedValueOnce(new Error("connect ECONNREFUSED"));
    const resFallback = await service.computeTravelMatrix(
      [
        { x: 106.7009, y: 10.7769 },
        { x: 106.6885, y: 10.7995 },
      ],
      "osrm",
    );
    expect(resFallback.provider).toBe("haversine_fallback");
    expect(resFallback.fallbackReason).toContain("ECONNREFUSED");
    expect(resFallback.matrix[0]![1]).toBeGreaterThan(0);
  });

  it("returns OSRM road GeoJSON polyline and falls back cleanly to straight segments", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            code: "Ok",
            routes: [
              {
                distance: 1450.2,
                duration: 210.8,
                geometry: {
                  type: "LineString",
                  coordinates: [
                    [105.8542, 21.0285],
                    [105.8515, 21.0265],
                    [105.849, 21.0288],
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(new Response("Too Many Requests", { status: 429 }));
    vi.stubGlobal("fetch", fetchMock);

    const service = new GeoRoutingService({
      osrmBaseUrl: "https://osrm.example.test",
      osrmTimeoutMs: 2000,
    });

    const okRoute = await service.computeRouteGeometry([
      { x: 105.8542, y: 21.0285 },
      { x: 105.849, y: 21.0288 },
    ]);
    expect(okRoute.provider).toBe("osrm");
    expect(okRoute.distanceMeters).toBe(1450);
    expect(okRoute.durationSeconds).toBe(211);
    expect(okRoute.geometry.coordinates).toHaveLength(3);

    const straightRoute = await service.computeRouteGeometry([
      { x: 106.7009, y: 10.7769 },
      { x: 106.698, y: 10.7725 },
    ]);
    expect(straightRoute.provider).toBe("straight");
    expect(straightRoute.geometry.coordinates).toHaveLength(2);
    expect(straightRoute.fallbackReason).toContain("429");
  });
});

describe("Geo API Routes & Solving Hanoi/HCMC Presets with Real Binary", () => {
  let tmpDir: string;
  let server: BuiltServer;
  let baseUrl: string;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tsptw-geo-api-"));
    server = await buildServer({
      logger: false,
      config: {
        sqlitePath: path.join(tmpDir, "geo.sqlite"),
        tempDir: tmpDir,
        maxConcurrentJobs: 2,
        maxQueueDepth: 8,
        rateLimitMax: 200,
        solveRateLimitMax: 50,
        trustProxy: true,
        osrmBaseUrl: "http://127.0.0.1:9",
      },
    });
    baseUrl = await server.app.listen({ port: 0, host: "127.0.0.1" });
  });

  afterAll(async () => {
    await server.app.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("lists all 67 geo presets (3 featured + 64 VN provinces), validates schemas, and solves diverse provinces via ./build/tsptw", async () => {
    const listRes = await server.app.inject({ method: "GET", url: "/api/v1/geo/presets" });
    expect(listRes.statusCode).toBe(200);
    const allNames = listGeoPresets().map((p) => p.name);
    expect(allNames.slice(0, 3)).toEqual([
      "hanoi_inner_25",
      "hcmc_central_25",
      "vietnam_64_provinces",
    ]);
    const provinceNames = allNames.filter((n) => n.startsWith("vn_"));
    expect(provinceNames).toHaveLength(64);
    expect(allNames).toHaveLength(67);

    for (const pName of provinceNames) {
      const pDetail = getGeoPreset(pName);
      expect(pDetail).not.toBeNull();
      const parsed = GeoPresetDetailSchema.safeParse(pDetail);
      expect(parsed.success, `Schema check failed for ${pName}`).toBe(true);
      expect(pDetail!.n).toBe(20);
      expect(pDetail!.nodes).toHaveLength(21);
      for (const node of pDetail!.nodes.slice(1)) {
        expect(node.e + node.s).toBeLessThanOrEqual(node.l);
      }
    }

    const cases = [
      { presetName: "hanoi_inner_25", expectedN: 25, timeLimitSec: 0.4 },
      { presetName: "hcmc_central_25", expectedN: 25, timeLimitSec: 0.4 },
      { presetName: "vietnam_64_provinces", expectedN: 64, timeLimitSec: 1.2 },
      { presetName: "vn_06_ha_giang", expectedN: 20, timeLimitSec: 0.3 },
      { presetName: "vn_33_da_nang", expectedN: 20, timeLimitSec: 0.3 },
      { presetName: "vn_45_lam_dong", expectedN: 20, timeLimitSec: 0.3 },
      { presetName: "vn_64_ca_mau", expectedN: 20, timeLimitSec: 0.3 },
    ] as const;

    for (let idx = 0; idx < cases.length; idx++) {
      const tc = cases[idx]!;
      const clientIp = `198.51.100.${10 + idx}`;
      const ipHeaders = { "x-forwarded-for": clientIp };
      const detailRes = await server.app.inject({
        method: "GET",
        url: `/api/v1/geo/presets/${tc.presetName}`,
        headers: ipHeaders,
      });
      expect(detailRes.statusCode).toBe(200);
      const preset = detailRes.json();
      expect(preset.n).toBe(tc.expectedN);
      expect(getGeoPreset(tc.presetName)).not.toBeNull();

      const solveRes = await server.app.inject({
        method: "POST",
        url: "/api/v1/solve",
        headers: ipHeaders,
        payload: {
          input: {
            kind: "structured",
            label: preset.title,
            distanceMetric: "haversine",
            geoOptions: {
              startTimeSec: preset.startTimeSec,
              speedKmh: preset.defaultSpeedKmh ?? 30,
              circuity: preset.defaultCircuity ?? 1.0,
              routeMode: preset.routeMode,
            },
            nodes: preset.nodes,
          },
          config: { solver: "alns", timeLimitSec: tc.timeLimitSec, seed: 42, telemetryMs: 50 },
        },
      });
      expect(solveRes.statusCode).toBe(202);
      const solved = solveRes.json();
      expect(solved.coordinateSource).toBe("geo");
      expect(solved.routingMeta.provider).toBe("haversine");
      expect(solved.n).toBe(tc.expectedN + 1); // N stops + closed return sink

      const sseResp = await fetch(`${baseUrl}${solved.streamUrl}`, { headers: ipHeaders });
      const sseText = await sseResp.text();
      expect(sseText).toContain("event: summary");

      const jobRes = await server.app.inject({
        method: "GET",
        url: `/api/v1/jobs/${solved.jobId}`,
        headers: ipHeaders,
      });
      expect(jobRes.statusCode).toBe(200);
      const job = jobRes.json();
      expect(job.status).toBe("completed");
      expect(job.feasible).toBe(true);
      expect(job.bestSolutions.length).toBeGreaterThanOrEqual(1);

      const schedRes = await server.app.inject({
        method: "GET",
        url: `/api/v1/jobs/${solved.jobId}/schedule`,
        headers: ipHeaders,
      });
      expect(schedRes.statusCode).toBe(200);
      expect(schedRes.json().stops).toHaveLength(tc.expectedN + 1);
    }
  });

  it("relaxes all vertices to s=0, e=0, l=INF when ignoreTimeWindows is enabled", async () => {
    const ipHeaders = { "x-forwarded-for": "198.51.100.99" };
    const presetRes = await server.app.inject({
      method: "GET",
      url: "/api/v1/geo/presets/vn_02_ha_tay_son_tay",
      headers: ipHeaders,
    });
    expect(presetRes.statusCode).toBe(200);
    const preset = presetRes.json();

    const solveRes = await server.app.inject({
      method: "POST",
      url: "/api/v1/solve",
      headers: ipHeaders,
      payload: {
        input: {
          kind: "structured",
          label: `${preset.title} (Pure TSP)`,
          distanceMetric: "haversine",
          geoOptions: {
            startTimeSec: preset.startTimeSec,
            speedKmh: 30,
            circuity: 1.0,
            routeMode: preset.routeMode,
          },
          nodes: preset.nodes,
        },
        config: { solver: "alns", ignoreTimeWindows: true, timeLimitSec: 0.4, seed: 42 },
      },
    });
    expect(solveRes.statusCode).toBe(202);
    const solved = solveRes.json();

    const sseResp = await fetch(`${baseUrl}${solved.streamUrl}`, { headers: ipHeaders });
    await sseResp.text();

    const jobRes = await server.app.inject({
      method: "GET",
      url: `/api/v1/jobs/${solved.jobId}`,
      headers: ipHeaders,
    });
    expect(jobRes.statusCode).toBe(200);
    const job = jobRes.json();
    expect(job.status).toBe("completed");
    expect(job.feasible).toBe(true);
    expect(job.config.ignoreTimeWindows).toBe(true);
    for (const c of job.customers) {
      expect(c.e).toBe(0);
      expect(c.s).toBe(0);
      expect(c.l).toBeGreaterThanOrEqual(10_000_000);
    }
  });
});
