import { z } from "zod";
import { SolverEngineSchema } from "./solver-events.js";

export const UserRoleSchema = z.enum(["user", "operator", "admin"]);
export const AdminPermissionSchema = z.enum([
  "stats:read",
  "health:read",
  "runtime:read",
  "runtime:manage",
  "jobs:manage",
  "audit:read",
  "users:read",
  "users:manage",
  "security:manage",
  "billing:manage",
  "shares:manage",
]);
export type AdminPermission = z.infer<typeof AdminPermissionSchema>;

export const ROLE_PERMISSIONS: Record<z.infer<typeof UserRoleSchema>, readonly AdminPermission[]> = {
  user: [],
  operator: ["stats:read", "health:read", "runtime:read", "runtime:manage", "jobs:manage", "audit:read"],
  admin: [
    "stats:read",
    "health:read",
    "runtime:read",
    "runtime:manage",
    "jobs:manage",
    "audit:read",
    "users:read",
    "users:manage",
    "security:manage",
    "billing:manage",
    "shares:manage",
  ],
};

export function hasRolePermission(
  role: z.infer<typeof UserRoleSchema> | null | undefined,
  permission: AdminPermission,
): boolean {
  if (!role) return false;
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}
export const UserStatusSchema = z.enum(["active", "suspended"]);
export const PlanIdSchema = z.enum(["guest", "free", "starter", "pro", "enterprise"]);

export const PlanInfoSchema = z.object({
  id: PlanIdSchema,
  name: z.string(),
  monthlySolveLimit: z.number().int().positive().nullable(),
  dailySolveLimit: z.number().int().positive().nullable(),
  maxN: z.number().int().positive(),
  maxTimeLimitSec: z.number().positive(),
  allowedSolvers: z.array(SolverEngineSchema),
  rateLimitPerMin: z.number().int().positive(),
  maxApiKeys: z.number().int().nonnegative(),
  historyRetentionDays: z.number().int().positive(),
  allowPdfExport: z.boolean(),
  priceVndMonth: z.number().int().nonnegative(),
});

export const UsageSummarySchema = z.object({
  period: z.string(),
  periodType: z.enum(["month", "day"]),
  solvesUsed: z.number().int().nonnegative(),
  solvesLimit: z.number().int().positive().nullable(),
  cpuSecondsUsed: z.number().nonnegative(),
  geoRoutesUsed: z.number().int().nonnegative(),
});

export const AuthUserSchema = z.object({
  id: z.string(),
  email: z.string().email(),
  displayName: z.string(),
  avatarUrl: z.string().nullable(),
  role: UserRoleSchema,
  planId: PlanIdSchema,
  status: UserStatusSchema,
  hasPassword: z.boolean(),
  providers: z.array(z.string()),
  emailVerifiedAt: z.string().nullable().default(null),
  mfaEnabled: z.boolean().default(false),
  createdAt: z.string(),
});

export const AuthMeResponseSchema = z.object({
  authenticated: z.boolean(),
  user: AuthUserSchema.nullable(),
  plan: PlanInfoSchema,
  usage: UsageSummarySchema,
  googleOAuthEnabled: z.boolean(),
  guestSolveEnabled: z.boolean(),
});

export const RegisterRequestSchema = z.object({
  email: z.string().trim().email().max(160),
  password: z.string().min(8).max(128),
  displayName: z.string().trim().min(1).max(80),
});

export const LoginRequestSchema = z.object({
  email: z.string().trim().email().max(160),
  password: z.string().min(1).max(128),
});

export const ChangePasswordRequestSchema = z.object({
  currentPassword: z.string().min(1).max(128).optional(),
  newPassword: z.string().min(8).max(128),
});

export const ApiKeyItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  keyPrefix: z.string(),
  scopes: z.array(z.string()),
  lastUsedAt: z.string().nullable(),
  expiresAt: z.string().nullable(),
  revokedAt: z.string().nullable(),
  createdAt: z.string(),
});

export const CreateApiKeyRequestSchema = z.object({
  name: z.string().trim().min(1).max(80),
  scopes: z.array(z.string().min(1).max(40)).min(1).max(10).default(["solve:write", "jobs:read"]),
  expiresInDays: z.number().int().min(1).max(3650).nullable().optional(),
});

export const CreateApiKeyResponseSchema = z.object({
  apiKey: ApiKeyItemSchema,
  rawKey: z.string(),
});

export const ListApiKeysResponseSchema = z.object({
  items: z.array(ApiKeyItemSchema),
  maxApiKeys: z.number().int().nonnegative(),
});

export const SessionItemSchema = z.object({
  id: z.string(),
  ipAddress: z.string().nullable(),
  userAgent: z.string().nullable(),
  createdAt: z.string(),
  lastSeenAt: z.string(),
  expiresAt: z.string(),
  isCurrent: z.boolean(),
});

export const ListSessionsResponseSchema = z.object({
  items: z.array(SessionItemSchema),
});

export const ListPlansResponseSchema = z.object({
  plans: z.array(PlanInfoSchema),
});

export const SubscriptionInfoSchema = z.object({
  id: z.string(),
  planId: PlanIdSchema,
  status: z.string(),
  provider: z.string(),
  currentPeriodStart: z.string().nullable(),
  currentPeriodEnd: z.string().nullable(),
  createdAt: z.string(),
});

export const SubscriptionMeResponseSchema = z.object({
  plan: PlanInfoSchema,
  subscription: SubscriptionInfoSchema.nullable(),
});

export const ChangePlanRequestSchema = z.object({
  planId: z.enum(["free", "starter", "pro", "enterprise"]),
});

export const AdminUserItemSchema = z.object({
  id: z.string(),
  email: z.string(),
  displayName: z.string(),
  role: UserRoleSchema,
  planId: PlanIdSchema,
  status: UserStatusSchema,
  emailVerifiedAt: z.string().nullable(),
  mfaEnabled: z.boolean().default(false),
  lockedUntil: z.string().nullable().default(null),
  createdAt: z.string(),
  lastLoginAt: z.string().nullable(),
  solvesThisMonth: z.number().int().nonnegative(),
});

export const AdminUsersListResponseSchema = z.object({
  items: z.array(AdminUserItemSchema),
  total: z.number().int().nonnegative(),
});

export const AdminUpdateUserRequestSchema = z.object({
  planId: PlanIdSchema.optional(),
  status: UserStatusSchema.optional(),
  role: UserRoleSchema.optional(),
});

export const AdminAuditLogItemSchema = z.object({
  id: z.number().int(),
  actorUserId: z.string().nullable(),
  actorEmail: z.string().nullable(),
  action: z.string(),
  targetType: z.string().nullable(),
  targetId: z.string().nullable(),
  ipAddress: z.string().nullable(),
  metadataJson: z.string().nullable(),
  createdAt: z.string(),
});

export const AdminAuditLogsResponseSchema = z.object({
  items: z.array(AdminAuditLogItemSchema),
  total: z.number().int().nonnegative(),
});

export const AdminStatsResponseSchema = z.object({
  totalUsers: z.number().int(),
  activeUsers: z.number().int(),
  totalJobs: z.number().int(),
  solvesThisMonth: z.number().int(),
  cpuSecondsThisMonth: z.number(),
  geoRoutesThisMonth: z.number().int(),
  activeApiKeys: z.number().int(),
  usersByPlan: z.record(z.string(), z.number().int()),
});

export const AdminRuntimeActiveJobSchema = z.object({
  jobId: z.string(),
  userId: z.string().nullable(),
  userEmail: z.string().nullable(),
  instanceLabel: z.string(),
  n: z.number().int().nonnegative(),
  solver: SolverEngineSchema,
  timeLimitSec: z.number().positive(),
  pid: z.number().int().nullable(),
  startedAt: z.string(),
  elapsedMs: z.number().int().nonnegative(),
  latestIter: z.number().int().nonnegative().nullable(),
  latestBestCost: z.number().nullable(),
  feasible: z.boolean().nullable(),
  cancelRequested: z.boolean(),
});

export const AdminRuntimeQueuedJobSchema = z.object({
  position: z.number().int().positive(),
  jobId: z.string(),
  userId: z.string().nullable(),
  userEmail: z.string().nullable(),
  instanceLabel: z.string(),
  n: z.number().int().nonnegative(),
  solver: SolverEngineSchema,
  timeLimitSec: z.number().positive(),
  enqueuedAt: z.string(),
});

export const AdminRuntimeStateResponseSchema = z.object({
  acceptingNewJobs: z.boolean(),
  maxConcurrentJobs: z.number().int().min(1),
  maxQueueDepth: z.number().int().min(1),
  activeCount: z.number().int().nonnegative(),
  queuedCount: z.number().int().nonnegative(),
  activeJobs: z.array(AdminRuntimeActiveJobSchema),
  queuedJobs: z.array(AdminRuntimeQueuedJobSchema),
  serverTime: z.string(),
});

export const AdminUpdateRuntimeConfigRequestSchema = z.object({
  maxConcurrentJobs: z.number().int().min(1).max(16).optional(),
  maxQueueDepth: z.number().int().min(1).max(64).optional(),
  acceptingNewJobs: z.boolean().optional(),
});

export const AdminSystemHealthResponseSchema = z.object({
  status: z.enum(["ok", "degraded"]),
  solverBinaryAvailable: z.boolean(),
  solverBinPath: z.string(),
  solverVersion: z.string().default("ALNS-4VND-EP v2.0"),
  pythonAvailable: z.boolean(),
  ortoolsScriptAvailable: z.boolean(),
  osrmBaseUrl: z.string(),
  sqliteSizeBytes: z.number().int().nonnegative().nullable(),
  uptimeSec: z.number().nonnegative(),
  memoryRssBytes: z.number().int().nonnegative(),
  memoryHeapUsedBytes: z.number().int().nonnegative(),
  cpuCount: z.number().int().positive(),
  activeJobs: z.number().int().nonnegative(),
  queuedJobs: z.number().int().nonnegative(),
  acceptingNewJobs: z.boolean(),
  allowGuestSolve: z.boolean(),
  allowSelfServePlanSwitch: z.boolean(),
});

export const AdminBillingOrderItemSchema = z.object({
  id: z.string(),
  userId: z.string(),
  userEmail: z.string(),
  userDisplayName: z.string(),
  planId: PlanIdSchema,
  billingCycle: z.enum(["monthly", "annual"]).default("monthly"),
  amountVnd: z.number().int().nonnegative(),
  currency: z.string(),
  provider: z.string(),
  status: z.enum(["pending", "paid", "failed", "expired"]),
  paymentCode: z.string(),
  qrUrl: z.string().nullable(),
  paidAt: z.string().nullable(),
  createdAt: z.string(),
});

export const AdminBillingOrdersListResponseSchema = z.object({
  items: z.array(AdminBillingOrderItemSchema),
  total: z.number().int().nonnegative(),
});

export const AdminApiKeyItemSchema = z.object({
  id: z.string(),
  userId: z.string(),
  userEmail: z.string(),
  name: z.string(),
  keyPrefix: z.string(),
  scopes: z.array(z.string()),
  lastUsedAt: z.string().nullable(),
  expiresAt: z.string().nullable(),
  revokedAt: z.string().nullable(),
  createdAt: z.string(),
});

export const AdminApiKeysListResponseSchema = z.object({
  items: z.array(AdminApiKeyItemSchema),
  total: z.number().int().nonnegative(),
});

export const AdminShareItemSchema = z.object({
  id: z.string(),
  jobId: z.string(),
  userId: z.string(),
  userEmail: z.string(),
  label: z.string().nullable(),
  expiresAt: z.string(),
  revokedAt: z.string().nullable(),
  viewCount: z.number().int().nonnegative(),
  createdAt: z.string(),
});

export const AdminSharesListResponseSchema = z.object({
  items: z.array(AdminShareItemSchema),
  total: z.number().int().nonnegative(),
});

export const ForgotPasswordRequestSchema = z.object({
  email: z.string().trim().email().max(160),
});

export const ResetPasswordRequestSchema = z.object({
  token: z.string().min(16).max(256),
  newPassword: z.string().min(8).max(128),
});

export const VerifyEmailConfirmRequestSchema = z.object({
  token: z.string().min(16).max(256),
});

export const OkMessageResponseSchema = z.object({
  ok: z.boolean(),
  message: z.string(),
  devToken: z.string().optional(),
});

export const BillingOrderStatusSchema = z.enum(["pending", "paid", "failed", "expired"]);
export const BillingCycleSchema = z.enum(["monthly", "annual"]);

export const ANNUAL_DISCOUNT_RATE = 0.2;

export function computeAnnualMonthlyPriceVnd(priceVndMonth: number): number {
  if (priceVndMonth <= 0) return 0;
  return Math.round((priceVndMonth * (1 - ANNUAL_DISCOUNT_RATE)) / 1000) * 1000;
}

export function computeAnnualTotalVnd(priceVndMonth: number): number {
  return computeAnnualMonthlyPriceVnd(priceVndMonth) * 12;
}

export const DEFAULT_CITY_CENTERS: Record<"hanoi" | "hcmc", [number, number]> = {
  hanoi: [105.8342, 21.0278],
  hcmc: [106.7009, 10.7769],
};

export const DEFAULT_GEO_DEPOT_COORD: { id: number; x: number; y: number } = {
  id: 0,
  x: 105.8542,
  y: 21.0285,
};

export const BillingOrderItemSchema = z.object({
  id: z.string(),
  userId: z.string(),
  planId: PlanIdSchema,
  billingCycle: BillingCycleSchema.default("monthly"),
  amountVnd: z.number().int().nonnegative(),
  currency: z.string(),
  provider: z.string(),
  status: BillingOrderStatusSchema,
  paymentCode: z.string(),
  qrUrl: z.string().nullable(),
  paidAt: z.string().nullable(),
  createdAt: z.string(),
});

export const CreateCheckoutRequestSchema = z.object({
  planId: z.enum(["starter", "pro", "enterprise"]),
  billingCycle: BillingCycleSchema.default("monthly"),
});

export const CreateCheckoutResponseSchema = z.object({
  order: BillingOrderItemSchema,
  sandboxMode: z.boolean(),
});

export const ListBillingOrdersResponseSchema = z.object({
  items: z.array(BillingOrderItemSchema),
});

export const BillingWebhookPayloadSchema = z.object({
  paymentCode: z.string().min(4).max(64),
  amountVnd: z.number().int().nonnegative().optional(),
  providerRef: z.string().max(128).optional(),
});

export const UserPreferencesSchema = z.object({
  language: z.enum(["en", "vi"]).default("en"),
  themeMode: z.enum(["light", "dark", "system"]).default("light"),
  density: z.enum(["comfortable", "compact"]).default("comfortable"),
  reducedMotion: z.boolean().default(false),
  distanceUnit: z.enum(["km", "m", "abstract"]).default("km"),
  timeFormat: z.enum(["24h", "12h"]).default("24h"),
  mapStyle: z.enum(["positron", "voyager", "dark-matter"]).default("positron"),
  defaultSpeedKmh: z.number().min(5).max(120).default(30),
  defaultCircuity: z.number().min(1.0).max(2.5).default(1.3),
  defaultSolver: SolverEngineSchema.default("alns"),
  defaultTimeLimitSec: z.number().min(0.1).max(60).default(5),
});

export const UpdateUserPreferencesRequestSchema = UserPreferencesSchema.partial();

export const UpdateProfileRequestSchema = z.object({
  displayName: z.string().trim().min(1).max(80),
  avatarUrl: z.string().max(400_000).nullable().optional(),
});

export const DeleteAccountRequestSchema = z.object({
  password: z.string().min(1).max(128).optional(),
  confirmEmail: z.string().trim().email().max(160),
});

export const RevokeOtherSessionsResponseSchema = z.object({
  ok: z.boolean(),
  revokedCount: z.number().int().nonnegative(),
});

export const ExportUserDataResponseSchema = z.object({
  exportedAt: z.string(),
  user: AuthUserSchema,
  plan: PlanInfoSchema,
  preferences: UserPreferencesSchema,
  usage: UsageSummarySchema,
  apiKeys: z.array(ApiKeyItemSchema),
  recentJobsCount: z.number().int().nonnegative(),
});

export const SecurityLogItemSchema = z.object({
  id: z.number().int(),
  action: z.string(),
  ipAddress: z.string().nullable(),
  metadataJson: z.string().nullable(),
  createdAt: z.string(),
});

export const ListSecurityLogsResponseSchema = z.object({
  items: z.array(SecurityLogItemSchema),
});

export const MfaSetupResponseSchema = z.object({
  secret: z.string(),
  otpauthUrl: z.string(),
});

export const MfaEnableRequestSchema = z.object({
  code: z.string().trim().min(6).max(8),
});

export const MfaEnableResponseSchema = z.object({
  ok: z.boolean(),
  recoveryCodes: z.array(z.string()),
});

export const MfaDisableRequestSchema = z.object({
  password: z.string().min(1).max(128).optional(),
  code: z.string().trim().min(6).max(32),
});

export const MfaVerifyLoginRequestSchema = z.object({
  challengeToken: z.string().min(16).max(256),
  code: z.string().trim().min(6).max(32),
});

export const LoginMfaChallengeResponseSchema = z.object({
  mfaRequired: z.literal(true),
  challengeToken: z.string(),
  message: z.string(),
});

export const SavedProjectItemSchema = z.object({
  id: z.string(),
  userId: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  coordinateSource: z.enum(["mds", "explicit", "geo"]),
  n: z.number().int().nonnegative(),
  tags: z.array(z.string()),
  instanceJson: z.string(),
  configJson: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const CreateProjectRequestSchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(400).nullable().optional(),
  coordinateSource: z.enum(["mds", "explicit", "geo"]),
  n: z.number().int().nonnegative(),
  tags: z.array(z.string().trim().min(1).max(30)).max(8).default([]),
  instanceJson: z.string().min(2).max(2_000_000),
  configJson: z.string().max(50_000).nullable().optional(),
});

export const UpdateProjectRequestSchema = CreateProjectRequestSchema.partial();

export const ListProjectsResponseSchema = z.object({
  items: z.array(SavedProjectItemSchema),
});

export const CreateShareRequestSchema = z.object({
  label: z.string().trim().max(120).optional(),
  ttlHours: z.number().int().min(1).max(720).default(168),
});

export const RouteShareItemSchema = z.object({
  id: z.string(),
  jobId: z.string(),
  label: z.string().nullable(),
  expiresAt: z.string(),
  revokedAt: z.string().nullable(),
  viewCount: z.number().int().nonnegative(),
  createdAt: z.string(),
});

export const CreateShareResponseSchema = z.object({
  share: RouteShareItemSchema,
  token: z.string(),
  sharePath: z.string(),
});

export const ListSharesResponseSchema = z.object({
  items: z.array(RouteShareItemSchema),
});

export const PublicShareStopSchema = z.object({
  order: z.number().int().nonnegative(),
  customerId: z.number().int().nonnegative(),
  name: z.string().nullable(),
  x: z.number(),
  y: z.number(),
  e: z.number(),
  l: z.number(),
  s: z.number(),
  arrival: z.number().nullable(),
  finish: z.number().nullable(),
});

export const PublicRouteShareResponseSchema = z.object({
  shareId: z.string(),
  label: z.string(),
  instanceLabel: z.string(),
  coordinateSource: z.enum(["mds", "explicit", "geo"]),
  feasible: z.boolean().nullable(),
  travelCost: z.number().nullable(),
  expiresAt: z.string(),
  stops: z.array(PublicShareStopSchema),
});

export type UserRole = z.infer<typeof UserRoleSchema>;
export type UserStatus = z.infer<typeof UserStatusSchema>;
export type PlanId = z.infer<typeof PlanIdSchema>;
export type PlanInfo = z.infer<typeof PlanInfoSchema>;
export type UsageSummary = z.infer<typeof UsageSummarySchema>;
export type AuthUser = z.infer<typeof AuthUserSchema>;
export type AuthMeResponse = z.infer<typeof AuthMeResponseSchema>;
export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;
export type LoginRequest = z.infer<typeof LoginRequestSchema>;
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequestSchema>;
export type ApiKeyItem = z.infer<typeof ApiKeyItemSchema>;
export type CreateApiKeyRequest = z.infer<typeof CreateApiKeyRequestSchema>;
export type CreateApiKeyResponse = z.infer<typeof CreateApiKeyResponseSchema>;
export type ListApiKeysResponse = z.infer<typeof ListApiKeysResponseSchema>;
export type SessionItem = z.infer<typeof SessionItemSchema>;
export type ListSessionsResponse = z.infer<typeof ListSessionsResponseSchema>;
export type ListPlansResponse = z.infer<typeof ListPlansResponseSchema>;
export type SubscriptionInfo = z.infer<typeof SubscriptionInfoSchema>;
export type SubscriptionMeResponse = z.infer<typeof SubscriptionMeResponseSchema>;
export type ChangePlanRequest = z.infer<typeof ChangePlanRequestSchema>;
export type AdminUserItem = z.infer<typeof AdminUserItemSchema>;
export type AdminUsersListResponse = z.infer<typeof AdminUsersListResponseSchema>;
export type AdminUpdateUserRequest = z.infer<typeof AdminUpdateUserRequestSchema>;
export type AdminAuditLogItem = z.infer<typeof AdminAuditLogItemSchema>;
export type AdminAuditLogsResponse = z.infer<typeof AdminAuditLogsResponseSchema>;
export type AdminStatsResponse = z.infer<typeof AdminStatsResponseSchema>;
export type AdminRuntimeActiveJob = z.infer<typeof AdminRuntimeActiveJobSchema>;
export type AdminRuntimeQueuedJob = z.infer<typeof AdminRuntimeQueuedJobSchema>;
export type AdminRuntimeStateResponse = z.infer<typeof AdminRuntimeStateResponseSchema>;
export type AdminUpdateRuntimeConfigRequest = z.infer<typeof AdminUpdateRuntimeConfigRequestSchema>;
export type AdminSystemHealthResponse = z.infer<typeof AdminSystemHealthResponseSchema>;
export type AdminBillingOrderItem = z.infer<typeof AdminBillingOrderItemSchema>;
export type AdminBillingOrdersListResponse = z.infer<typeof AdminBillingOrdersListResponseSchema>;
export type AdminApiKeyItem = z.infer<typeof AdminApiKeyItemSchema>;
export type AdminApiKeysListResponse = z.infer<typeof AdminApiKeysListResponseSchema>;
export type AdminShareItem = z.infer<typeof AdminShareItemSchema>;
export type AdminSharesListResponse = z.infer<typeof AdminSharesListResponseSchema>;
export type ForgotPasswordRequest = z.infer<typeof ForgotPasswordRequestSchema>;
export type ResetPasswordRequest = z.infer<typeof ResetPasswordRequestSchema>;
export type VerifyEmailConfirmRequest = z.infer<typeof VerifyEmailConfirmRequestSchema>;
export type OkMessageResponse = z.infer<typeof OkMessageResponseSchema>;
export type BillingOrderStatus = z.infer<typeof BillingOrderStatusSchema>;
export type BillingCycle = z.infer<typeof BillingCycleSchema>;
export type BillingOrderItem = z.infer<typeof BillingOrderItemSchema>;
export type CreateCheckoutRequest = z.infer<typeof CreateCheckoutRequestSchema>;
export type CreateCheckoutResponse = z.infer<typeof CreateCheckoutResponseSchema>;
export type ListBillingOrdersResponse = z.infer<typeof ListBillingOrdersResponseSchema>;
export type BillingWebhookPayload = z.infer<typeof BillingWebhookPayloadSchema>;
export type UserPreferences = z.infer<typeof UserPreferencesSchema>;
export type UpdateUserPreferencesRequest = z.infer<typeof UpdateUserPreferencesRequestSchema>;
export type UpdateProfileRequest = z.infer<typeof UpdateProfileRequestSchema>;
export type DeleteAccountRequest = z.infer<typeof DeleteAccountRequestSchema>;
export type RevokeOtherSessionsResponse = z.infer<typeof RevokeOtherSessionsResponseSchema>;
export type ExportUserDataResponse = z.infer<typeof ExportUserDataResponseSchema>;
export type SecurityLogItem = z.infer<typeof SecurityLogItemSchema>;
export type ListSecurityLogsResponse = z.infer<typeof ListSecurityLogsResponseSchema>;
export type MfaSetupResponse = z.infer<typeof MfaSetupResponseSchema>;
export type MfaEnableRequest = z.infer<typeof MfaEnableRequestSchema>;
export type MfaEnableResponse = z.infer<typeof MfaEnableResponseSchema>;
export type MfaDisableRequest = z.infer<typeof MfaDisableRequestSchema>;
export type MfaVerifyLoginRequest = z.infer<typeof MfaVerifyLoginRequestSchema>;
export type LoginMfaChallengeResponse = z.infer<typeof LoginMfaChallengeResponseSchema>;
export type SavedProjectItem = z.infer<typeof SavedProjectItemSchema>;
export type CreateProjectRequest = z.infer<typeof CreateProjectRequestSchema>;
export type UpdateProjectRequest = z.infer<typeof UpdateProjectRequestSchema>;
export type ListProjectsResponse = z.infer<typeof ListProjectsResponseSchema>;
export type CreateShareRequest = z.infer<typeof CreateShareRequestSchema>;
export type RouteShareItem = z.infer<typeof RouteShareItemSchema>;
export type CreateShareResponse = z.infer<typeof CreateShareResponseSchema>;
export type ListSharesResponse = z.infer<typeof ListSharesResponseSchema>;
export type PublicShareStop = z.infer<typeof PublicShareStopSchema>;
export type PublicRouteShareResponse = z.infer<typeof PublicRouteShareResponseSchema>;
