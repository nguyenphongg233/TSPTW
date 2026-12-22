import type { FastifyInstance, FastifyReply } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import {
  AdminAuditLogsResponseSchema,
  AdminStatsResponseSchema,
  AdminUpdateUserRequestSchema,
  AdminUsersListResponseSchema,
  AuthUserSchema,
  PlanIdSchema,
  UserStatusSchema,
} from "@tsptw/shared";
import { requireAdmin } from "../middleware/auth.js";
import type { AuthService } from "../services/auth-service.js";

export interface AdminRouteDeps {
  authService: AuthService;
}

const AdminUsersQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
  search: z.string().max(160).optional(),
  planId: PlanIdSchema.optional(),
  status: UserStatusSchema.optional(),
});

const AdminAuditLogsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  action: z.string().max(120).optional(),
});

const UserIdParamsSchema = z.object({
  id: z.string().min(1).max(128),
});

function setNoStoreHeaders(reply: FastifyReply): void {
  reply.header("Cache-Control", "no-store");
}

export function registerAdminRoutes(app: FastifyInstance, deps: AdminRouteDeps): void {
  const typed = app.withTypeProvider<ZodTypeProvider>();

  typed.get(
    "/api/v1/admin/users",
    {
      preHandler: requireAdmin,
      schema: {
        querystring: AdminUsersQuerySchema,
        response: {
          200: AdminUsersListResponseSchema,
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      return deps.authService.listUsersAdmin(req.query);
    },
  );

  typed.patch(
    "/api/v1/admin/users/:id",
    {
      preHandler: requireAdmin,
      schema: {
        params: UserIdParamsSchema,
        body: AdminUpdateUserRequestSchema,
        response: {
          200: AuthUserSchema,
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      return deps.authService.updateUserAdmin(
        req.auth.user!,
        req.params.id,
        req.body,
        req.ip || null,
      );
    },
  );

  typed.get(
    "/api/v1/admin/audit-logs",
    {
      preHandler: requireAdmin,
      schema: {
        querystring: AdminAuditLogsQuerySchema,
        response: {
          200: AdminAuditLogsResponseSchema,
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      return deps.authService.listAuditLogsAdmin(req.query);
    },
  );

  typed.get(
    "/api/v1/admin/stats",
    {
      preHandler: requireAdmin,
      schema: {
        response: {
          200: AdminStatsResponseSchema,
        },
      },
    },
    async (_req, reply) => {
      setNoStoreHeaders(reply);
      return deps.authService.getAdminStats();
    },
  );
}
