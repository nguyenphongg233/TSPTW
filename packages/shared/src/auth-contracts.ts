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
