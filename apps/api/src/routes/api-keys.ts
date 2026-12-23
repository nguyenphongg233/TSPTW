import type { FastifyInstance, FastifyReply } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import {
  CreateApiKeyRequestSchema,
  CreateApiKeyResponseSchema,
  ListApiKeysResponseSchema,
} from "@tsptw/shared";
import { requireSession } from "../middleware/auth.js";
import type { AuthService } from "../services/auth-service.js";

export interface ApiKeysRouteDeps {
  authService: AuthService;
}

const ApiKeyIdParamsSchema = z.object({
  id: z.string().min(1).max(128),
});

function setNoStoreHeaders(reply: FastifyReply): void {
  reply.header("Cache-Control", "no-store");
}

export function registerApiKeysRoutes(app: FastifyInstance, deps: ApiKeysRouteDeps): void {
  const typed = app.withTypeProvider<ZodTypeProvider>();

  typed.get(
    "/api/v1/api-keys",
    {
      preHandler: requireSession,
      schema: {
        response: {
          200: ListApiKeysResponseSchema,
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      const items = deps.authService.listApiKeys(req.auth.user!.id);
      return {
        items,
        maxApiKeys: req.auth.plan.maxApiKeys,
      };
    },
  );

  typed.post(
    "/api/v1/api-keys",
    {
      preHandler: requireSession,
      schema: {
        body: CreateApiKeyRequestSchema,
        response: {
          201: CreateApiKeyResponseSchema,
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      const result = deps.authService.createApiKey(req.auth.user!, req.body, req.ip || null);
      return reply.code(201).send(result);
    },
  );

  typed.delete(
    "/api/v1/api-keys/:id",
    {
      preHandler: requireSession,
      schema: {
        params: ApiKeyIdParamsSchema,
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      deps.authService.revokeApiKey(req.auth.user!, req.params.id, req.ip || null);
      return reply.code(200).send({ ok: true });
    },
  );

  typed.post(
    "/api/v1/api-keys/:id/rotate",
    {
      preHandler: requireSession,
      schema: {
        params: ApiKeyIdParamsSchema,
        response: {
          200: CreateApiKeyResponseSchema,
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      const result = deps.authService.rotateApiKey(req.auth.user!, req.params.id, req.ip || null);
      return reply.code(200).send(result);
    },
  );
}
