import { z } from "zod";
import { SolverEngineSchema } from "./solver-events.js";

export const UserRoleSchema = z.enum(["user", "admin"]);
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

export const BillingOrderItemSchema = z.object({
  id: z.string(),
  userId: z.string(),
  planId: PlanIdSchema,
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
export type ForgotPasswordRequest = z.infer<typeof ForgotPasswordRequestSchema>;
export type ResetPasswordRequest = z.infer<typeof ResetPasswordRequestSchema>;
export type VerifyEmailConfirmRequest = z.infer<typeof VerifyEmailConfirmRequestSchema>;
export type OkMessageResponse = z.infer<typeof OkMessageResponseSchema>;
export type BillingOrderStatus = z.infer<typeof BillingOrderStatusSchema>;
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
