import type {
  GeoRouteResponse,
  GeoSearchResponse,
  GeoSearchResult,
  RoutingMeta,
} from "@tsptw/shared";

const EARTH_RADIUS_M = 6_371_000;
const DEG_TO_RAD = Math.PI / 180;
const MAX_OSRM_NODES = 101;

export interface GeoCoordPoint {
  x: number;
  y: number;
}

export interface HaversineOptions {
  speedKmh: number;
  circuity: number;
}

export interface GeoMatrixResult {
  matrix: number[][];
  provider: RoutingMeta["provider"];
  fallbackReason?: string;
}

export interface GeoRoutingOptions {
  osrmBaseUrl: string;
  osrmTimeoutMs: number;
  maxCacheEntries?: number;
  nominatimBaseUrl?: string;
  nominatimTimeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export function haversineDistanceMeters(
  lng1: number,
  lat1: number,
  lng2: number,
  lat2: number,
): number {
  const dLat = (lat2 - lat1) * DEG_TO_RAD;
  const dLng = (lng2 - lng1) * DEG_TO_RAD;
  const lat1Rad = lat1 * DEG_TO_RAD;
  const lat2Rad = lat2 * DEG_TO_RAD;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1Rad) * Math.cos(lat2Rad) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return EARTH_RADIUS_M * c;
}

export function computeHaversineMatrix(
  coords: ReadonlyArray<GeoCoordPoint>,
  opts: HaversineOptions = { speedKmh: 30, circuity: 1.3 },
): number[][] {
  const m = coords.length;
  const metersPerSec = Math.max(0.5, (opts.speedKmh * 1000) / 3600);
  const circuity = Math.max(1.0, opts.circuity);
  const matrix: number[][] = Array.from({ length: m }, () => new Array<number>(m).fill(0));

  for (let i = 0; i < m; i++) {
    const a = coords[i]!;
    for (let j = i + 1; j < m; j++) {
      const b = coords[j]!;
      const roadMeters = haversineDistanceMeters(a.x, a.y, b.x, b.y) * circuity;
      const sameSpot = Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6;
      const sec = sameSpot ? 0 : Math.max(1, Math.round(roadMeters / metersPerSec));
      matrix[i]![j] = sec;
      matrix[j]![i] = sec;
    }
  }
  return matrix;
}

function buildCoordPath(coords: ReadonlyArray<GeoCoordPoint>): string {
  return coords.map((pt) => `${pt.x.toFixed(6)},${pt.y.toFixed(6)}`).join(";");
}

function buildCoordKey(coords: ReadonlyArray<GeoCoordPoint>, suffix = ""): string {
  const pts = coords.map((pt) => `${pt.x.toFixed(5)},${pt.y.toFixed(5)}`).join(";");
  return suffix ? `${pts}|${suffix}` : pts;
}

function setLru<K, V>(map: Map<K, V>, key: K, value: V, maxSize: number): void {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  if (map.size > maxSize) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
}

export class JobMatrixCache {
  private readonly store = new Map<string, { n: number; travelMatrix: number[] }>();

  constructor(private readonly maxEntries = 128) {}

  set(jobId: string, entry: { n: number; travelMatrix: number[] }): void {
    setLru(this.store, jobId, entry, this.maxEntries);
  }

  get(jobId: string): { n: number; travelMatrix: number[] } | undefined {
    const found = this.store.get(jobId);
    if (found) {
      this.store.delete(jobId);
      this.store.set(jobId, found);
    }
    return found;
  }
}

export class GeoRoutingService {
  private readonly tableCache = new Map<string, number[][]>();
  private readonly routeCache = new Map<string, GeoRouteResponse>();
  private readonly searchCache = new Map<string, GeoSearchResponse>();
  private readonly osrmBaseUrl: string;
  private readonly osrmTimeoutMs: number;
  private readonly nominatimBaseUrl: string;
  private readonly nominatimTimeoutMs: number;
  private readonly fetchImpl?: typeof fetch;
  private readonly maxCacheEntries: number;

  constructor(options: GeoRoutingOptions) {
    this.osrmBaseUrl = options.osrmBaseUrl.replace(/\/+$/, "");
    this.osrmTimeoutMs = Math.max(500, options.osrmTimeoutMs);
    this.nominatimBaseUrl = (
      options.nominatimBaseUrl ?? "https://nominatim.openstreetmap.org"
    ).replace(/\/+$/, "");
    this.nominatimTimeoutMs = Math.max(500, options.nominatimTimeoutMs ?? 6000);
    this.fetchImpl = options.fetchImpl;
    this.maxCacheEntries = options.maxCacheEntries ?? 64;
  }

  private getFetch(): typeof fetch {
    return this.fetchImpl ?? fetch;
  }

  async searchPlaces(query: string, limit = 5): Promise<GeoSearchResponse> {
    const q = query.trim();
    const clampedLimit = Math.min(10, Math.max(1, Math.trunc(limit) || 5));
    if (q.length < 2) {
      return { query: q, provider: "fallback", results: [] };
    }

    const cacheKey = `${this.nominatimBaseUrl}|${clampedLimit}|${q.toLowerCase()}`;
    const cached = this.searchCache.get(cacheKey);
    if (cached) {
      this.searchCache.delete(cacheKey);
      this.searchCache.set(cacheKey, cached);
      return cached;
    }

    const url = `${this.nominatimBaseUrl}/search?format=jsonv2&limit=${clampedLimit}&q=${encodeURIComponent(q)}`;
    try {
      const response = await this.getFetch()(url, {
        headers: {
          Accept: "application/json",
          "User-Agent": "TSPTW-Studio/1.0",
        },
        signal: AbortSignal.timeout(this.nominatimTimeoutMs),
      });
      if (!response.ok) {
        return { query: q, provider: "fallback", results: [] };
      }
      const raw = (await response.json()) as unknown;
      if (!Array.isArray(raw)) {
        return { query: q, provider: "fallback", results: [] };
      }

      const results: GeoSearchResult[] = [];
      for (const item of raw) {
        if (!item || typeof item !== "object") continue;
        const record = item as {
          display_name?: unknown;
          name?: unknown;
          lon?: unknown;
          lat?: unknown;
          type?: unknown;
        };
        const displayName = typeof record.display_name === "string" ? record.display_name.trim() : "";
        const rawName = typeof record.name === "string" ? record.name.trim() : "";
        const lng = Number(record.lon);
        const lat = Number(record.lat);
        if (!displayName || !Number.isFinite(lng) || !Number.isFinite(lat)) continue;
        const shortName = rawName || displayName.split(",")[0]?.trim() || q;
        results.push({
          displayName,
          shortName,
          lng,
          lat,
          ...(typeof record.type === "string" && record.type.length > 0
            ? { type: record.type }
            : {}),
        });
      }

      const payload: GeoSearchResponse = {
        query: q,
        provider: "nominatim",
        results,
      };
      setLru(this.searchCache, cacheKey, payload, this.maxCacheEntries);
      return payload;
    } catch {
      return { query: q, provider: "fallback", results: [] };
    }
  }

  async computeTravelMatrix(
    coords: ReadonlyArray<GeoCoordPoint>,
    metric: "osrm" | "haversine",
    opts: HaversineOptions = { speedKmh: 30, circuity: 1.3 },
  ): Promise<GeoMatrixResult> {
    if (metric === "haversine") {
      return {
        matrix: computeHaversineMatrix(coords, opts),
        provider: "haversine",
      };
    }

    if (coords.length > MAX_OSRM_NODES) {
      return {
        matrix: computeHaversineMatrix(coords, opts),
        provider: "haversine_fallback",
        fallbackReason: `Instance has ${coords.length} nodes (> 100 stops OSRM limit); used Haversine street estimate.`,
      };
    }

    const cacheKey = buildCoordKey(coords, `t:${this.osrmBaseUrl}`);
    const cached = this.tableCache.get(cacheKey);
    if (cached) {
      this.tableCache.delete(cacheKey);
      this.tableCache.set(cacheKey, cached);
      return { matrix: cached, provider: "osrm" };
    }

    const url = `${this.osrmBaseUrl}/table/v1/driving/${buildCoordPath(coords)}?annotations=duration`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.osrmTimeoutMs);

    try {
      const response = await this.getFetch()(url, {
        signal: controller.signal,
        headers: { Accept: "application/json" },
      });
      if (!response.ok) {
        throw new Error(`OSRM HTTP ${response.status}`);
      }
      const data = (await response.json()) as {
        code?: string;
        durations?: Array<Array<number | null>>;
      };
      if (data.code !== "Ok" || !Array.isArray(data.durations) || data.durations.length !== coords.length) {
        throw new Error(`Unexpected OSRM table payload (${data.code ?? "invalid"})`);
      }

      let fallbackMatrix: number[][] | null = null;
      let repairedCells = 0;
      const m = coords.length;
      const matrix: number[][] = Array.from({ length: m }, () => new Array<number>(m).fill(0));

      for (let i = 0; i < m; i++) {
        const row = data.durations[i];
        if (!Array.isArray(row) || row.length !== m) {
          throw new Error(`Malformed OSRM duration row ${i}`);
        }
        for (let j = 0; j < m; j++) {
          if (i === j) {
            matrix[i]![j] = 0;
            continue;
          }
          const dur = row[j];
          if (typeof dur === "number" && Number.isFinite(dur) && dur >= 0) {
            matrix[i]![j] = Math.max(1, Math.round(dur));
          } else {
            if (!fallbackMatrix) {
              fallbackMatrix = computeHaversineMatrix(coords, {
                speedKmh: opts.speedKmh,
                circuity: opts.circuity * 1.5,
              });
            }
            matrix[i]![j] = Math.max(1, fallbackMatrix[i]![j]!);
            repairedCells += 1;
          }
        }
      }

      setLru(this.tableCache, cacheKey, matrix, this.maxCacheEntries);
      return {
        matrix,
        provider: "osrm",
        ...(repairedCells > 0
          ? { fallbackReason: `Patched ${repairedCells} unreachable OSRM cell(s) with Haversine estimate.` }
          : {}),
      };
    } catch (err) {
      const reason =
        err instanceof Error && err.name === "AbortError"
          ? `OSRM request timed out after ${this.osrmTimeoutMs}ms`
          : err instanceof Error
            ? err.message
            : "OSRM routing unavailable";
      return {
        matrix: computeHaversineMatrix(coords, opts),
        provider: "haversine_fallback",
        fallbackReason: `${reason}; used Haversine street estimate.`,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async computeRouteGeometry(
    coords: ReadonlyArray<GeoCoordPoint>,
    opts: HaversineOptions = { speedKmh: 30, circuity: 1.3 },
  ): Promise<GeoRouteResponse> {
    const straightCoords: Array<[number, number]> = coords.map((pt) => [pt.x, pt.y]);
    let rawMeters = 0;
    for (let i = 1; i < coords.length; i++) {
      rawMeters += haversineDistanceMeters(
        coords[i - 1]!.x,
        coords[i - 1]!.y,
        coords[i]!.x,
        coords[i]!.y,
      );
    }
    const estDistanceMeters = Math.round(rawMeters * opts.circuity);
    const estDurationSeconds = Math.round(
      estDistanceMeters / Math.max(0.5, (opts.speedKmh * 1000) / 3600),
    );

    if (coords.length > MAX_OSRM_NODES) {
      return {
        provider: "straight",
        fallbackReason: `Tour has ${coords.length} waypoints (> 100 OSRM limit); showing straight segments.`,
        distanceMeters: estDistanceMeters,
        durationSeconds: estDurationSeconds,
        geometry: { type: "LineString", coordinates: straightCoords },
      };
    }

    const cacheKey = buildCoordKey(coords, `r:${this.osrmBaseUrl}`);
    const cached = this.routeCache.get(cacheKey);
    if (cached) {
      this.routeCache.delete(cacheKey);
      this.routeCache.set(cacheKey, cached);
      return cached;
    }

    const overview = coords.length > 35 ? "simplified" : "full";
    const url = `${this.osrmBaseUrl}/route/v1/driving/${buildCoordPath(coords)}?overview=${overview}&geometries=geojson`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.osrmTimeoutMs);

    try {
      const response = await this.getFetch()(url, {
        signal: controller.signal,
        headers: { Accept: "application/json" },
      });
      if (!response.ok) {
        throw new Error(`OSRM HTTP ${response.status}`);
      }
      const data = (await response.json()) as {
        code?: string;
        routes?: Array<{
          distance?: number;
          duration?: number;
          geometry?: { type?: string; coordinates?: Array<[number, number]> };
        }>;
      };
      const first = data.routes?.[0];
      if (
        data.code !== "Ok" ||
        !first?.geometry ||
        first.geometry.type !== "LineString" ||
        !Array.isArray(first.geometry.coordinates) ||
        first.geometry.coordinates.length < 2
      ) {
        throw new Error(`Unexpected OSRM route payload (${data.code ?? "invalid"})`);
      }

      const result: GeoRouteResponse = {
        provider: "osrm",
        distanceMeters: Math.max(0, Math.round(first.distance ?? estDistanceMeters)),
        durationSeconds: Math.max(0, Math.round(first.duration ?? estDurationSeconds)),
        geometry: {
          type: "LineString",
          coordinates: first.geometry.coordinates.map(([lng, lat]) => [lng, lat]),
        },
      };
      setLru(this.routeCache, cacheKey, result, this.maxCacheEntries);
      return result;
    } catch (err) {
      const reason =
        err instanceof Error && err.name === "AbortError"
          ? `OSRM route timed out after ${this.osrmTimeoutMs}ms`
          : err instanceof Error
            ? err.message
            : "OSRM route unavailable";
      return {
        provider: "straight",
        fallbackReason: reason,
        distanceMeters: estDistanceMeters,
        durationSeconds: estDurationSeconds,
        geometry: { type: "LineString", coordinates: straightCoords },
      };
    } finally {
      clearTimeout(timer);
    }
  }
}
