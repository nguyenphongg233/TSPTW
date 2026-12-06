import { z } from "zod";
import {
  AuthMeResponseSchema,
  CancelJobResponseSchema,
  ErrorResponseSchema,
  GeoPresetDetailSchema,
  GeoPresetListResponseSchema,
  GeoRouteResponseSchema,
  HealthResponseSchema,
  JobDetailSchema,
  JobListResponseSchema,
  PresetCatalogResponseSchema,
  PresetDetailResponseSchema,
  SolveResponseSchema,
  type AuthMeResponse,
  type CancelJobResponse,
  type ChangePasswordRequest,
  type Coordinate2D,
  type GeoPresetDetail,
  type GeoPresetListResponse,
  type GeoRouteResponse,
  type HealthResponse,
  type JobDetail,
  type JobListResponse,
  type LoginRequest,
  type PresetCatalogResponse,
  type PresetDetailResponse,
  type RegisterRequest,
  type SolveRequest,
  type SolveResponse,
} from "@tsptw/shared";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function getApiBaseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_API_URL;
  if (raw === undefined) {
    return "http://localhost:4000";
  }
  const normalized = raw.trim().replace(/\/+$/, "");
  if (normalized === "" || normalized === "same-origin") {
    return "";
  }
  return normalized;
}

export function getDisplayApiBaseUrl(browserOrigin?: string): string {
  const configured = getApiBaseUrl();
  if (configured.length > 0) {
    return configured;
  }
  if (browserOrigin && browserOrigin.trim().length > 0) {
    return browserOrigin.trim().replace(/\/+$/, "");
  }
  return "http://localhost:8080";
}

async function requestJson<T>(
  path: string,
  init: RequestInit | undefined,
  parse: (data: unknown) => T,
): Promise<T> {
  const url = `${getApiBaseUrl()}${path}`;
  let response: Response;
  try {
    response = await fetch(url, {
      credentials: "include",
      ...init,
      headers: {
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...(init?.headers ?? {}),
      },
    });
  } catch (err) {
    throw new ApiError(
      0,
      "NETWORK_ERROR",
      err instanceof Error ? err.message : "Unable to reach TSPTW API server",
    );
  }

  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }

  if (!response.ok) {
    const parsedErr = ErrorResponseSchema.safeParse(body);
    if (parsedErr.success) {
      throw new ApiError(
        response.status,
        parsedErr.data.error.code,
        parsedErr.data.error.message,
        parsedErr.data.error.details,
      );
    }
    throw new ApiError(
      response.status,
      `HTTP_${response.status}`,
      `API request failed with status ${response.status}`,
      body,
    );
  }

  return parse(body);
}

export async function getHealth(): Promise<HealthResponse> {
  return requestJson("/api/v1/health", undefined, (d) =>
    HealthResponseSchema.parse(d),
  );
}

export async function listPresets(): Promise<PresetCatalogResponse> {
  return requestJson("/api/v1/presets", undefined, (d) =>
    PresetCatalogResponseSchema.parse(d),
  );
}

export async function getPreset(suite: string, name: string): Promise<PresetDetailResponse> {
  const path = `/api/v1/presets/${encodeURIComponent(suite)}/${encodeURIComponent(name)}`;
  return requestJson(path, undefined, (d) => PresetDetailResponseSchema.parse(d));
}

export async function submitSolve(payload: SolveRequest): Promise<SolveResponse> {
  return requestJson(
    "/api/v1/solve",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
    (d) => SolveResponseSchema.parse(d),
  );
}

export async function getJob(jobId: string): Promise<JobDetail> {
  return requestJson(`/api/v1/jobs/${encodeURIComponent(jobId)}`, undefined, (d) =>
    JobDetailSchema.parse(d),
  );
}

export interface JobScheduleStop {
  order: number;
  customerId: number;
  e: number;
  l: number;
  s: number;
  arrival: number;
  wait: number;
  start: number;
  finish: number;
  slack: number;
}

export interface JobScheduleResponse {
  jobId: string;
  seq: number;
  feasible: boolean;
  travelCost: number;
  completionTime: number;
  waitingTime: number;
  stops: JobScheduleStop[];
}

export async function getJobSchedule(
  jobId: string,
  seq?: number,
): Promise<JobScheduleResponse> {
  const qs = seq !== undefined ? `?seq=${seq}` : "";
  return requestJson(
    `/api/v1/jobs/${encodeURIComponent(jobId)}/schedule${qs}`,
    undefined,
    (d) => d as JobScheduleResponse,
  );
}

export async function listJobs(params: {
  limit?: number;
  offset?: number;
  status?: string;
  suite?: string;
} = {}): Promise<JobListResponse> {
  const qs = new URLSearchParams();
  if (params.limit !== undefined) qs.set("limit", String(params.limit));
  if (params.offset !== undefined) qs.set("offset", String(params.offset));
  if (params.status) qs.set("status", params.status);
  if (params.suite) qs.set("suite", params.suite);
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return requestJson(`/api/v1/jobs${suffix}`, undefined, (d) =>
    JobListResponseSchema.parse(d),
  );
}

export async function cancelJob(jobId: string): Promise<CancelJobResponse> {
  return requestJson(
    `/api/v1/jobs/${encodeURIComponent(jobId)}/cancel`,
    { method: "POST" },
    (d) => CancelJobResponseSchema.parse(d),
  );
}

export interface LeaderboardRow {
  suite: string;
  instance: string;
  presetSuite: string | null;
  n: number;
  refCost: number | null;
  alnsFeas: boolean;
  alnsCost: number | null;
  alnsGapPct: number | null;
  alnsTtbSec: number | null;
  alnsRamMb: number | null;
  gvnsFeas: boolean;
  gvnsCost: number | null;
  gvnsGapPct: number | null;
  ortoolsFeas: boolean;
  ortoolsCost: number | null;
  ortoolsGapPct: number | null;
  beatsBks: boolean;
  beatsGvns: boolean;
  beatsOrtools: boolean;
}

export interface HeadToHeadStats {
  total: number;
  wins: number;
  ties: number;
  losses: number;
}

export interface LeaderboardResponse {
  available: boolean;
  totalInstances: number;
  alnsFeasibleCount: number;
  bksBreakthroughCount: number;
  vsGvns: HeadToHeadStats;
  vsOrtools: HeadToHeadStats;
  suites: string[];
  rows: LeaderboardRow[];
}

export async function getBenchmarkLeaderboard(): Promise<LeaderboardResponse> {
  return requestJson("/api/v1/benchmarks/leaderboard", undefined, (d) => d as LeaderboardResponse);
}

export async function listGeoPresets(): Promise<GeoPresetListResponse> {
  return requestJson("/api/v1/geo/presets", undefined, (d) =>
    GeoPresetListResponseSchema.parse(d),
  );
}

export async function getGeoPreset(name: string): Promise<GeoPresetDetail> {
  return requestJson(`/api/v1/geo/presets/${encodeURIComponent(name)}`, undefined, (d) =>
    GeoPresetDetailSchema.parse(d),
  );
}

export async function fetchGeoRoute(
  coords: Array<Pick<Coordinate2D, "x" | "y">>,
): Promise<GeoRouteResponse> {
  return requestJson(
    "/api/v1/geo/route",
    {
      method: "POST",
      body: JSON.stringify({ coords, profile: "driving" }),
    },
    (d) => GeoRouteResponseSchema.parse(d),
  );
}

export async function getAuthMe(): Promise<AuthMeResponse> {
  return requestJson("/api/v1/auth/me", undefined, (d) => AuthMeResponseSchema.parse(d));
}

export async function registerAccount(payload: RegisterRequest): Promise<AuthMeResponse> {
  return requestJson(
    "/api/v1/auth/register",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
    (d) => AuthMeResponseSchema.parse(d),
  );
}

export async function loginAccount(payload: LoginRequest): Promise<AuthMeResponse> {
  return requestJson(
    "/api/v1/auth/login",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
    (d) => AuthMeResponseSchema.parse(d),
  );
}

export async function logoutAccount(): Promise<AuthMeResponse> {
  return requestJson(
    "/api/v1/auth/logout",
    { method: "POST" },
    (d) => AuthMeResponseSchema.parse(d),
  );
}

const ChangePasswordResponseSchema = z.object({
  ok: z.boolean(),
});

export function sanitizeClientNextPath(raw: string | null | undefined): string {
  if (!raw) return "/";
  const trimmed = raw.trim();
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return "/";
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return "/";
  }
  return trimmed;
}

export async function changePassword(payload: ChangePasswordRequest): Promise<{ ok: boolean }> {
  return requestJson(
    "/api/v1/auth/password",
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
    (d) => ChangePasswordResponseSchema.parse(d),
  );
}

export function getGoogleOAuthUrl(nextPath = "/"): string {
  const safeNext = sanitizeClientNextPath(nextPath);
  const base = getApiBaseUrl();
  return `${base}/api/v1/auth/google/start?next=${encodeURIComponent(safeNext)}`;
}
