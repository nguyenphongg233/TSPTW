import { z } from "zod";
import {
  AdminApiKeysListResponseSchema,
  AdminAuditLogsResponseSchema,
  AdminBillingOrderItemSchema,
  AdminBillingOrdersListResponseSchema,
  AdminRuntimeStateResponseSchema,
  AdminSharesListResponseSchema,
  AdminStatsResponseSchema,
  AdminSystemHealthResponseSchema,
  AdminUserItemSchema,
  AdminUsersListResponseSchema,
  AuthMeResponseSchema,
  AuthUserSchema,
  BillingOrderItemSchema,
  CancelJobResponseSchema,
  CreateApiKeyResponseSchema,
  CreateCheckoutResponseSchema,
  CreateShareResponseSchema,
  DeleteJobResponseSchema,
  ErrorResponseSchema,
  ExportUserDataResponseSchema,
  GeoPresetDetailSchema,
  GeoPresetListResponseSchema,
  GeoRouteResponseSchema,
  GeoSearchResponseSchema,
  HealthResponseSchema,
  JobDetailSchema,
  JobListResponseSchema,
  ListApiKeysResponseSchema,
  ListBillingOrdersResponseSchema,
  ListPlansResponseSchema,
  ListProjectsResponseSchema,
  ListSecurityLogsResponseSchema,
  ListSessionsResponseSchema,
  ListSharesResponseSchema,
  LoginMfaChallengeResponseSchema,
  MfaEnableResponseSchema,
  MfaSetupResponseSchema,
  OkMessageResponseSchema,
  PresetCatalogResponseSchema,
  PresetDetailResponseSchema,
  PublicRouteShareResponseSchema,
  RevokeOtherSessionsResponseSchema,
  SavedProjectItemSchema,
  SolveResponseSchema,
  SubscriptionMeResponseSchema,
  UserPreferencesSchema,
  type AdminApiKeysListResponse,
  type AdminAuditLogsResponse,
  type AdminBillingOrdersListResponse,
  type AdminRuntimeStateResponse,
  type AdminSharesListResponse,
  type AdminStatsResponse,
  type AdminSystemHealthResponse,
  type AdminUpdateRuntimeConfigRequest,
  type AdminUpdateUserRequest,
  type AdminUserItem,
  type AdminUsersListResponse,
  type AuthMeResponse,
  type AuthUser,
  type BillingOrderItem,
  type CancelJobResponse,
  type ChangePasswordRequest,
  type ChangePlanRequest,
  type Coordinate2D,
  type CreateApiKeyRequest,
  type CreateApiKeyResponse,
  type CreateCheckoutRequest,
  type CreateCheckoutResponse,
  type CreateProjectRequest,
  type CreateShareRequest,
  type CreateShareResponse,
  type DeleteAccountRequest,
  type DeleteJobResponse,
  type ExportUserDataResponse,
  type GeoPresetDetail,
  type GeoPresetListResponse,
  type GeoRouteResponse,
  type GeoSearchResponse,
  type HealthResponse,
  type JobDetail,
  type JobListResponse,
  type ListApiKeysResponse,
  type ListBillingOrdersResponse,
  type ListPlansResponse,
  type ListProjectsResponse,
  type ListSecurityLogsResponse,
  type ListSessionsResponse,
  type ListSharesResponse,
  type LoginMfaChallengeResponse,
  type LoginRequest,
  type MfaDisableRequest,
  type MfaEnableResponse,
  type MfaSetupResponse,
  type MfaVerifyLoginRequest,
  type OkMessageResponse,
  type PresetCatalogResponse,
  type PresetDetailResponse,
  type PublicRouteShareResponse,
  type RegisterRequest,
  type ResetPasswordRequest,
  type RevokeOtherSessionsResponse,
  type SavedProjectItem,
  type SolveRequest,
  type SolveResponse,
  type SubscriptionMeResponse,
  type UpdateProfileRequest,
  type UpdateProjectRequest,
  type UpdateUserPreferencesRequest,
  type UserPreferences,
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

export async function deleteJob(jobId: string): Promise<DeleteJobResponse> {
  return requestJson(
    `/api/v1/jobs/${encodeURIComponent(jobId)}`,
    { method: "DELETE" },
    (d) => DeleteJobResponseSchema.parse(d),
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

const LoginResponseSchema = z.union([
  LoginMfaChallengeResponseSchema,
  AuthMeResponseSchema,
]);

export async function loginAccount(
  payload: LoginRequest,
): Promise<AuthMeResponse | LoginMfaChallengeResponse> {
  return requestJson(
    "/api/v1/auth/login",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
    (d) => LoginResponseSchema.parse(d),
  );
}

export async function verifyMfaLogin(
  payload: MfaVerifyLoginRequest,
): Promise<AuthMeResponse> {
  return requestJson(
    "/api/v1/auth/mfa/verify-login",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
    (d) => AuthMeResponseSchema.parse(d),
  );
}

export async function setupMfa(): Promise<MfaSetupResponse> {
  return requestJson(
    "/api/v1/auth/mfa/setup",
    { method: "POST" },
    (d) => MfaSetupResponseSchema.parse(d),
  );
}

export async function enableMfa(code: string): Promise<MfaEnableResponse> {
  return requestJson(
    "/api/v1/auth/mfa/enable",
    {
      method: "POST",
      body: JSON.stringify({ code }),
    },
    (d) => MfaEnableResponseSchema.parse(d),
  );
}

export async function disableMfa(payload: MfaDisableRequest): Promise<{ ok: boolean }> {
  return requestJson(
    "/api/v1/auth/mfa/disable",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
    (d) => OkFlagResponseSchema.parse(d),
  );
}

export async function listSecurityLogs(): Promise<ListSecurityLogsResponse> {
  return requestJson("/api/v1/auth/security-log", undefined, (d) =>
    ListSecurityLogsResponseSchema.parse(d),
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

const OkFlagResponseSchema = z.object({
  ok: z.boolean(),
});

const AdminUpdateUserResponseSchema = z.object({
  user: AdminUserItemSchema,
});

export async function listApiKeys(): Promise<ListApiKeysResponse> {
  return requestJson("/api/v1/api-keys", undefined, (d) =>
    ListApiKeysResponseSchema.parse(d),
  );
}

export async function createApiKey(
  payload: CreateApiKeyRequest,
): Promise<CreateApiKeyResponse> {
  return requestJson(
    "/api/v1/api-keys",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
    (d) => CreateApiKeyResponseSchema.parse(d),
  );
}

export async function revokeApiKey(id: string): Promise<{ ok: boolean }> {
  return requestJson(
    `/api/v1/api-keys/${encodeURIComponent(id)}`,
    { method: "DELETE" },
    (d) => OkFlagResponseSchema.parse(d),
  );
}

export async function rotateApiKey(id: string): Promise<CreateApiKeyResponse> {
  return requestJson(
    `/api/v1/api-keys/${encodeURIComponent(id)}/rotate`,
    { method: "POST" },
    (d) => CreateApiKeyResponseSchema.parse(d),
  );
}

export async function listSessions(): Promise<ListSessionsResponse> {
  return requestJson("/api/v1/auth/sessions", undefined, (d) =>
    ListSessionsResponseSchema.parse(d),
  );
}

export async function revokeSession(id: string): Promise<{ ok: boolean }> {
  return requestJson(
    `/api/v1/auth/sessions/${encodeURIComponent(id)}`,
    { method: "DELETE" },
    (d) => OkFlagResponseSchema.parse(d),
  );
}

export async function updateProfile(payload: UpdateProfileRequest): Promise<AuthUser> {
  return requestJson(
    "/api/v1/auth/profile",
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
    (d) => AuthUserSchema.parse(d),
  );
}

export async function revokeOtherSessions(): Promise<RevokeOtherSessionsResponse> {
  return requestJson(
    "/api/v1/auth/sessions/revoke-others",
    { method: "POST" },
    (d) => RevokeOtherSessionsResponseSchema.parse(d),
  );
}

export async function getUserPreferences(): Promise<UserPreferences> {
  return requestJson("/api/v1/auth/preferences", undefined, (d) =>
    UserPreferencesSchema.parse(d),
  );
}

export async function updateUserPreferences(
  patch: UpdateUserPreferencesRequest,
): Promise<UserPreferences> {
  return requestJson(
    "/api/v1/auth/preferences",
    {
      method: "PATCH",
      body: JSON.stringify(patch),
    },
    (d) => UserPreferencesSchema.parse(d),
  );
}

export async function exportUserData(): Promise<ExportUserDataResponse> {
  return requestJson("/api/v1/auth/export-data", undefined, (d) =>
    ExportUserDataResponseSchema.parse(d),
  );
}

export async function deleteAccount(payload: DeleteAccountRequest): Promise<{ ok: boolean }> {
  return requestJson(
    "/api/v1/auth/account",
    {
      method: "DELETE",
      body: JSON.stringify(payload),
    },
    (d) => OkFlagResponseSchema.parse(d),
  );
}

export async function listPlans(): Promise<ListPlansResponse> {
  return requestJson("/api/v1/plans", undefined, (d) =>
    ListPlansResponseSchema.parse(d),
  );
}

export async function getSubscriptionMe(): Promise<SubscriptionMeResponse> {
  return requestJson("/api/v1/subscriptions/me", undefined, (d) =>
    SubscriptionMeResponseSchema.parse(d),
  );
}

export async function changeSubscriptionPlan(
  planId: ChangePlanRequest["planId"],
): Promise<SubscriptionMeResponse> {
  return requestJson(
    "/api/v1/subscriptions/change",
    {
      method: "POST",
      body: JSON.stringify({ planId }),
    },
    (d) => SubscriptionMeResponseSchema.parse(d),
  );
}

export async function listAdminUsers(params: {
  limit?: number;
  offset?: number;
  search?: string;
  planId?: string;
  status?: string;
} = {}): Promise<AdminUsersListResponse> {
  const qs = new URLSearchParams();
  if (params.limit !== undefined) qs.set("limit", String(params.limit));
  if (params.offset !== undefined) qs.set("offset", String(params.offset));
  if (params.search) qs.set("search", params.search);
  if (params.planId) qs.set("planId", params.planId);
  if (params.status) qs.set("status", params.status);
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return requestJson(`/api/v1/admin/users${suffix}`, undefined, (d) =>
    AdminUsersListResponseSchema.parse(d),
  );
}

export async function updateAdminUser(
  id: string,
  patch: AdminUpdateUserRequest,
): Promise<{ user: Partial<AdminUserItem> & Pick<AuthUser, "id" | "email" | "displayName" | "role" | "planId" | "status" | "emailVerifiedAt" | "createdAt"> }> {
  return requestJson(
    `/api/v1/admin/users/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: JSON.stringify(patch),
    },
    (d) => {
      const wrapped = AdminUpdateUserResponseSchema.safeParse(d);
      if (wrapped.success) return wrapped.data;
      const fullItem = AdminUserItemSchema.safeParse(d);
      if (fullItem.success) return { user: fullItem.data };
      const authUser = AuthUserSchema.parse(d);
      return {
        user: {
          id: authUser.id,
          email: authUser.email,
          displayName: authUser.displayName,
          role: authUser.role,
          planId: authUser.planId,
          status: authUser.status,
          emailVerifiedAt: authUser.emailVerifiedAt,
          createdAt: authUser.createdAt,
        },
      };
    },
  );
}

export async function listAdminAuditLogs(params: {
  limit?: number;
  offset?: number;
  action?: string;
} = {}): Promise<AdminAuditLogsResponse> {
  const qs = new URLSearchParams();
  if (params.limit !== undefined) qs.set("limit", String(params.limit));
  if (params.offset !== undefined) qs.set("offset", String(params.offset));
  if (params.action) qs.set("action", params.action);
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return requestJson(`/api/v1/admin/audit-logs${suffix}`, undefined, (d) =>
    AdminAuditLogsResponseSchema.parse(d),
  );
}

export async function getAdminStats(): Promise<AdminStatsResponse> {
  return requestJson("/api/v1/admin/stats", undefined, (d) =>
    AdminStatsResponseSchema.parse(d),
  );
}

const AdminJobActionResponseSchema = z.object({
  ok: z.boolean(),
  status: z.string().nullable().default(null),
});

const AdminClearQueueResponseSchema = z.object({
  ok: z.boolean(),
  clearedCount: z.number().int().nonnegative().default(0),
});

const AdminRevokeSessionsResponseSchema = z.object({
  ok: z.boolean(),
  revokedCount: z.number().int().nonnegative().default(0),
});

const AdminBillingOrderMutationResponseSchema = z.union([
  z.object({ ok: z.boolean() }),
  z.object({ order: AdminBillingOrderItemSchema }),
  AdminBillingOrderItemSchema,
]);

export async function getAdminHealth(): Promise<AdminSystemHealthResponse> {
  return requestJson("/api/v1/admin/health", undefined, (d) =>
    AdminSystemHealthResponseSchema.parse(d),
  );
}

export async function getAdminRuntime(): Promise<AdminRuntimeStateResponse> {
  return requestJson("/api/v1/admin/runtime", undefined, (d) =>
    AdminRuntimeStateResponseSchema.parse(d),
  );
}

const AdminRuntimeLimitsResponseSchema = z.object({
  maxConcurrentJobs: z.number().int().min(1),
  maxQueueDepth: z.number().int().min(1),
  acceptingNewJobs: z.boolean(),
});

export async function updateAdminRuntime(
  patch: AdminUpdateRuntimeConfigRequest,
): Promise<z.infer<typeof AdminRuntimeLimitsResponseSchema>> {
  return requestJson(
    "/api/v1/admin/runtime",
    {
      method: "PATCH",
      body: JSON.stringify(patch),
    },
    (d) => AdminRuntimeLimitsResponseSchema.parse(d),
  );
}

export async function adminCancelJob(
  jobId: string,
): Promise<{ ok: boolean; status: string | null }> {
  return requestJson(
    `/api/v1/admin/jobs/${encodeURIComponent(jobId)}/cancel`,
    { method: "POST" },
    (d) => AdminJobActionResponseSchema.parse(d),
  );
}

export async function adminKillJob(
  jobId: string,
  reason?: string,
): Promise<{ ok: boolean; status: string | null }> {
  return requestJson(
    `/api/v1/admin/jobs/${encodeURIComponent(jobId)}/kill`,
    {
      method: "POST",
      body: JSON.stringify(reason ? { reason } : {}),
    },
    (d) => AdminJobActionResponseSchema.parse(d),
  );
}

export async function adminPromoteJob(jobId: string): Promise<{ ok: boolean }> {
  return requestJson(
    `/api/v1/admin/jobs/${encodeURIComponent(jobId)}/promote`,
    { method: "POST" },
    (d) => OkFlagResponseSchema.parse(d),
  );
}

export async function adminClearQueue(): Promise<{ ok: boolean; clearedCount: number }> {
  return requestJson(
    "/api/v1/admin/queue/clear",
    { method: "POST" },
    (d) => AdminClearQueueResponseSchema.parse(d),
  );
}

export async function adminRevokeUserSessions(
  userId: string,
): Promise<{ ok: boolean; revokedCount: number }> {
  return requestJson(
    `/api/v1/admin/users/${encodeURIComponent(userId)}/revoke-sessions`,
    { method: "POST" },
    (d) => AdminRevokeSessionsResponseSchema.parse(d),
  );
}

export async function adminUnlockUser(userId: string): Promise<{ ok: boolean }> {
  return requestJson(
    `/api/v1/admin/users/${encodeURIComponent(userId)}/unlock`,
    { method: "POST" },
    (d) => OkFlagResponseSchema.parse(d),
  );
}

export async function adminResetUserMfa(userId: string): Promise<{ ok: boolean }> {
  return requestJson(
    `/api/v1/admin/users/${encodeURIComponent(userId)}/reset-mfa`,
    { method: "POST" },
    (d) => OkFlagResponseSchema.parse(d),
  );
}

export async function adminResetUserQuota(userId: string): Promise<{ ok: boolean }> {
  return requestJson(
    `/api/v1/admin/users/${encodeURIComponent(userId)}/reset-quota`,
    { method: "POST" },
    (d) => OkFlagResponseSchema.parse(d),
  );
}

export async function adminSendPasswordReset(
  userId: string,
): Promise<{ ok: boolean; message: string }> {
  return requestJson(
    `/api/v1/admin/users/${encodeURIComponent(userId)}/send-password-reset`,
    { method: "POST" },
    (d) =>
      z
        .object({
          ok: z.boolean(),
          message: z.string(),
        })
        .parse(d),
  );
}

export async function listAdminBillingOrders(params: {
  limit?: number;
  offset?: number;
  status?: string;
  search?: string;
} = {}): Promise<AdminBillingOrdersListResponse> {
  const qs = new URLSearchParams();
  if (params.limit !== undefined) qs.set("limit", String(params.limit));
  if (params.offset !== undefined) qs.set("offset", String(params.offset));
  if (params.status && params.status !== "all") qs.set("status", params.status);
  if (params.search) qs.set("search", params.search);
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return requestJson(`/api/v1/admin/billing/orders${suffix}`, undefined, (d) =>
    AdminBillingOrdersListResponseSchema.parse(d),
  );
}

export async function adminApproveBillingOrder(orderId: string): Promise<{ ok: boolean }> {
  return requestJson(
    `/api/v1/admin/billing/orders/${encodeURIComponent(orderId)}/approve`,
    { method: "POST" },
    (d) => {
      const parsed = AdminBillingOrderMutationResponseSchema.parse(d);
      return { ok: "ok" in parsed ? parsed.ok : true };
    },
  );
}

export async function adminFailBillingOrder(orderId: string): Promise<{ ok: boolean }> {
  return requestJson(
    `/api/v1/admin/billing/orders/${encodeURIComponent(orderId)}/fail`,
    { method: "POST" },
    (d) => {
      const parsed = AdminBillingOrderMutationResponseSchema.parse(d);
      return { ok: "ok" in parsed ? parsed.ok : true };
    },
  );
}

export async function listAdminApiKeys(params: {
  limit?: number;
  offset?: number;
} = {}): Promise<AdminApiKeysListResponse> {
  const qs = new URLSearchParams();
  if (params.limit !== undefined) qs.set("limit", String(params.limit));
  if (params.offset !== undefined) qs.set("offset", String(params.offset));
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return requestJson(`/api/v1/admin/api-keys${suffix}`, undefined, (d) =>
    AdminApiKeysListResponseSchema.parse(d),
  );
}

export async function adminRevokeApiKey(id: string): Promise<{ ok: boolean }> {
  return requestJson(
    `/api/v1/admin/api-keys/${encodeURIComponent(id)}`,
    { method: "DELETE" },
    (d) => OkFlagResponseSchema.parse(d),
  );
}

export async function listAdminShares(params: {
  limit?: number;
  offset?: number;
} = {}): Promise<AdminSharesListResponse> {
  const qs = new URLSearchParams();
  if (params.limit !== undefined) qs.set("limit", String(params.limit));
  if (params.offset !== undefined) qs.set("offset", String(params.offset));
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return requestJson(`/api/v1/admin/shares${suffix}`, undefined, (d) =>
    AdminSharesListResponseSchema.parse(d),
  );
}

export async function adminRevokeShare(id: string): Promise<{ ok: boolean }> {
  return requestJson(
    `/api/v1/admin/shares/${encodeURIComponent(id)}`,
    { method: "DELETE" },
    (d) => OkFlagResponseSchema.parse(d),
  );
}

export async function requestPasswordReset(email: string): Promise<OkMessageResponse> {
  return requestJson(
    "/api/v1/auth/forgot-password",
    {
      method: "POST",
      body: JSON.stringify({ email }),
    },
    (d) => OkMessageResponseSchema.parse(d),
  );
}

export async function resetPassword(
  payload: ResetPasswordRequest,
): Promise<OkMessageResponse> {
  return requestJson(
    "/api/v1/auth/reset-password",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
    (d) => OkMessageResponseSchema.parse(d),
  );
}

export async function requestEmailVerification(): Promise<OkMessageResponse> {
  return requestJson(
    "/api/v1/auth/verify-email/request",
    { method: "POST" },
    (d) => OkMessageResponseSchema.parse(d),
  );
}

export async function confirmEmailVerification(token: string): Promise<OkMessageResponse> {
  return requestJson(
    "/api/v1/auth/verify-email/confirm",
    {
      method: "POST",
      body: JSON.stringify({ token }),
    },
    (d) => OkMessageResponseSchema.parse(d),
  );
}

const BillingWebhookResponseSchema = z.object({
  ok: z.boolean(),
  order: BillingOrderItemSchema,
  alreadyPaid: z.boolean().optional(),
});

export async function searchGeoPlaces(
  query: string,
  limit = 5,
): Promise<GeoSearchResponse> {
  const qs = new URLSearchParams({ q: query, limit: String(limit) });
  return requestJson(`/api/v1/geo/search?${qs.toString()}`, undefined, (d) =>
    GeoSearchResponseSchema.parse(d),
  );
}

export async function createBillingCheckout(
  planId: CreateCheckoutRequest["planId"],
  billingCycle: CreateCheckoutRequest["billingCycle"] = "monthly",
): Promise<CreateCheckoutResponse> {
  return requestJson(
    "/api/v1/subscriptions/checkout",
    {
      method: "POST",
      body: JSON.stringify({ planId, billingCycle }),
    },
    (d) => CreateCheckoutResponseSchema.parse(d),
  );
}

export async function listBillingOrders(): Promise<ListBillingOrdersResponse> {
  return requestJson("/api/v1/subscriptions/orders", undefined, (d) =>
    ListBillingOrdersResponseSchema.parse(d),
  );
}

export async function confirmSandboxBillingWebhook(
  paymentCode: string,
): Promise<{ ok: boolean; order: BillingOrderItem; alreadyPaid?: boolean }> {
  return requestJson(
    "/api/v1/subscriptions/webhook",
    {
      method: "POST",
      body: JSON.stringify({ paymentCode }),
    },
    (d) => BillingWebhookResponseSchema.parse(d),
  );
}

export async function listProjects(): Promise<ListProjectsResponse> {
  return requestJson("/api/v1/projects", undefined, (d) =>
    ListProjectsResponseSchema.parse(d),
  );
}

export async function createProject(
  payload: CreateProjectRequest,
): Promise<SavedProjectItem> {
  return requestJson(
    "/api/v1/projects",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
    (d) => SavedProjectItemSchema.parse(d),
  );
}

export async function updateProject(
  id: string,
  patch: UpdateProjectRequest,
): Promise<SavedProjectItem> {
  return requestJson(
    `/api/v1/projects/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: JSON.stringify(patch),
    },
    (d) => SavedProjectItemSchema.parse(d),
  );
}

export async function deleteProject(id: string): Promise<{ ok: boolean }> {
  return requestJson(
    `/api/v1/projects/${encodeURIComponent(id)}`,
    { method: "DELETE" },
    (d) => OkFlagResponseSchema.parse(d),
  );
}

export async function duplicateProject(id: string): Promise<SavedProjectItem> {
  return requestJson(
    `/api/v1/projects/${encodeURIComponent(id)}/duplicate`,
    { method: "POST" },
    (d) => SavedProjectItemSchema.parse(d),
  );
}

export async function createJobShare(
  jobId: string,
  payload: CreateShareRequest,
): Promise<CreateShareResponse> {
  return requestJson(
    `/api/v1/jobs/${encodeURIComponent(jobId)}/share`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
    (d) => CreateShareResponseSchema.parse(d),
  );
}

export async function listShares(): Promise<ListSharesResponse> {
  return requestJson("/api/v1/shares", undefined, (d) =>
    ListSharesResponseSchema.parse(d),
  );
}

export async function revokeShare(id: string): Promise<{ ok: boolean }> {
  return requestJson(
    `/api/v1/shares/${encodeURIComponent(id)}`,
    { method: "DELETE" },
    (d) => OkFlagResponseSchema.parse(d),
  );
}

export async function getPublicRouteShare(
  token: string,
): Promise<PublicRouteShareResponse> {
  return requestJson(
    `/api/v1/public/share/${encodeURIComponent(token)}`,
    undefined,
    (d) => PublicRouteShareResponseSchema.parse(d),
  );
}
