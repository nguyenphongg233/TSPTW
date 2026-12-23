import crypto from "node:crypto";
import type { FastifyInstance, FastifyReply } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import {
  CreateProjectRequestSchema,
  ListProjectsResponseSchema,
  SavedProjectItemSchema,
  UpdateProjectRequestSchema,
  type PlanId,
} from "@tsptw/shared";
import type { AuthRepository } from "../db/auth-repository.js";
import { requireAuth, requireScope } from "../middleware/auth.js";
import { ValidationError } from "../services/inp-validator.js";

export interface ProjectsRouteDeps {
  authRepo: AuthRepository;
}

const PROJECT_LIMIT_BY_PLAN: Record<PlanId, number> = {
  guest: 0,
  free: 5,
  starter: 25,
  pro: 100,
  enterprise: 500,
};

const ProjectIdParamsSchema = z.object({
  id: z.string().min(1).max(128),
});

function setNoStoreHeaders(reply: FastifyReply): void {
  reply.header("Cache-Control", "no-store");
}

function getProjectLimit(planId: PlanId): number {
  return PROJECT_LIMIT_BY_PLAN[planId] ?? 0;
}

function assertUnderProjectLimit(
  authRepo: AuthRepository,
  userId: string,
  planId: PlanId,
): void {
  const limit = getProjectLimit(planId);
  const currentCount = authRepo.countProjectsByUser(userId);
  if (currentCount >= limit) {
    throw new ValidationError(
      403,
      "PROJECT_LIMIT_EXCEEDED",
      `Your ${planId} plan allows up to ${limit} saved projects`,
    );
  }
}

export function registerProjectsRoutes(app: FastifyInstance, deps: ProjectsRouteDeps): void {
  const typed = app.withTypeProvider<ZodTypeProvider>();

  typed.get(
    "/api/v1/projects",
    {
      preHandler: [requireAuth, requireScope("jobs:read")],
      schema: {
        response: {
          200: ListProjectsResponseSchema,
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      const items = deps.authRepo.listProjectsByUser(req.auth.user!.id);
      return { items };
    },
  );

  typed.post(
    "/api/v1/projects",
    {
      preHandler: [requireAuth, requireScope("jobs:write")],
      schema: {
        body: CreateProjectRequestSchema,
        response: {
          201: SavedProjectItemSchema,
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      const userId = req.auth.user!.id;
      assertUnderProjectLimit(deps.authRepo, userId, req.auth.plan.id);
      const created = deps.authRepo.createProject({
        id: crypto.randomUUID(),
        userId,
        name: req.body.name,
        description: req.body.description ?? null,
        coordinateSource: req.body.coordinateSource,
        n: req.body.n,
        tags: req.body.tags,
        instanceJson: req.body.instanceJson,
        configJson: req.body.configJson ?? null,
      });
      return reply.code(201).send(created);
    },
  );

  typed.get(
    "/api/v1/projects/:id",
    {
      preHandler: [requireAuth, requireScope("jobs:read")],
      schema: {
        params: ProjectIdParamsSchema,
        response: {
          200: SavedProjectItemSchema,
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      const project = deps.authRepo.findProjectByIdAndUser(req.params.id, req.auth.user!.id);
      if (!project) {
        throw new ValidationError(
          404,
          "PROJECT_NOT_FOUND",
          `Project '${req.params.id}' was not found`,
        );
      }
      return project;
    },
  );

  typed.patch(
    "/api/v1/projects/:id",
    {
      preHandler: [requireAuth, requireScope("jobs:write")],
      schema: {
        params: ProjectIdParamsSchema,
        body: UpdateProjectRequestSchema,
        response: {
          200: SavedProjectItemSchema,
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      const updated = deps.authRepo.updateProject(req.params.id, req.auth.user!.id, req.body);
      if (!updated) {
        throw new ValidationError(
          404,
          "PROJECT_NOT_FOUND",
          `Project '${req.params.id}' was not found`,
        );
      }
      return updated;
    },
  );

  typed.delete(
    "/api/v1/projects/:id",
    {
      preHandler: [requireAuth, requireScope("jobs:write")],
      schema: {
        params: ProjectIdParamsSchema,
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      const deleted = deps.authRepo.deleteProject(req.params.id, req.auth.user!.id);
      if (!deleted) {
        throw new ValidationError(
          404,
          "PROJECT_NOT_FOUND",
          `Project '${req.params.id}' was not found`,
        );
      }
      return reply.code(200).send({ ok: true });
    },
  );

  typed.post(
    "/api/v1/projects/:id/duplicate",
    {
      preHandler: [requireAuth, requireScope("jobs:write")],
      schema: {
        params: ProjectIdParamsSchema,
        response: {
          201: SavedProjectItemSchema,
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      const userId = req.auth.user!.id;
      const existing = deps.authRepo.findProjectByIdAndUser(req.params.id, userId);
      if (!existing) {
        throw new ValidationError(
          404,
          "PROJECT_NOT_FOUND",
          `Project '${req.params.id}' was not found`,
        );
      }
      assertUnderProjectLimit(deps.authRepo, userId, req.auth.plan.id);
      const cloned = deps.authRepo.createProject({
        id: crypto.randomUUID(),
        userId,
        name: `${existing.name.slice(0, 93)} (Copy)`,
        description: existing.description,
        coordinateSource: existing.coordinateSource,
        n: existing.n,
        tags: existing.tags,
        instanceJson: existing.instanceJson,
        configJson: existing.configJson,
      });
      return reply.code(201).send(cloned);
    },
  );
}
