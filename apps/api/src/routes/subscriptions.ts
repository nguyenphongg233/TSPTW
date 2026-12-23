import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import {
  BillingOrderItemSchema,
  BillingWebhookPayloadSchema,
  ChangePlanRequestSchema,
  CreateCheckoutRequestSchema,
  CreateCheckoutResponseSchema,
  ListBillingOrdersResponseSchema,
  ListPlansResponseSchema,
  SubscriptionMeResponseSchema,
} from "@tsptw/shared";
import type { ApiConfig } from "../config.js";
import { requireSession } from "../middleware/auth.js";
import type { AuthService } from "../services/auth-service.js";

export interface SubscriptionsRouteDeps {
  authService: AuthService;
  config?: Pick<ApiConfig, "authRateLimitMax">;
}

function setNoStoreHeaders(reply: FastifyReply): void {
  reply.header("Cache-Control", "no-store");
}

export function registerSubscriptionsRoutes(
  app: FastifyInstance,
  deps: SubscriptionsRouteDeps,
): void {
  const typed = app.withTypeProvider<ZodTypeProvider>();

  typed.get(
    "/api/v1/plans",
    {
      schema: {
        response: {
          200: ListPlansResponseSchema,
        },
      },
    },
    async () => {
      return { plans: deps.authService.listPlans() };
    },
  );

  typed.get(
    "/api/v1/subscriptions/me",
    {
      preHandler: requireSession,
      schema: {
        response: {
          200: SubscriptionMeResponseSchema,
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      return deps.authService.getSubscriptionMe(req.auth.user!);
    },
  );

  typed.post(
    "/api/v1/subscriptions/change",
    {
      preHandler: requireSession,
      schema: {
        body: ChangePlanRequestSchema,
        response: {
          200: SubscriptionMeResponseSchema,
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      return deps.authService.changePlan(req.auth.user!, req.body.planId, req.ip || null);
    },
  );

  typed.post(
    "/api/v1/subscriptions/checkout",
    {
      preHandler: requireSession,
      schema: {
        body: CreateCheckoutRequestSchema,
        response: {
          201: CreateCheckoutResponseSchema,
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      const created = deps.authService.createCheckoutOrder(
        req.auth.user!,
        req.body.planId,
        req.body.billingCycle,
        req.ip || null,
      );
      return reply.code(201).send(created);
    },
  );

  typed.get(
    "/api/v1/subscriptions/orders",
    {
      preHandler: requireSession,
      schema: {
        response: {
          200: ListBillingOrdersResponseSchema,
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      return deps.authService.listBillingOrders(req.auth.user!.id);
    },
  );

  typed.post(
    "/api/v1/subscriptions/webhook",
    {
      config: {
        rateLimit: {
          max: deps.config?.authRateLimitMax ?? 10,
          timeWindow: 60_000,
          keyGenerator: (req: FastifyRequest) => req.ip,
        },
      },
      schema: {
        body: BillingWebhookPayloadSchema,
        response: {
          200: z.object({
            ok: z.boolean(),
            order: BillingOrderItemSchema,
            alreadyPaid: z.boolean(),
          }),
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      const rawSecret = req.headers["x-billing-webhook-secret"];
      const providedSecret = typeof rawSecret === "string" ? rawSecret : undefined;
      return deps.authService.confirmBillingWebhook(
        req.body,
        providedSecret,
        req.ip || null,
      );
    },
  );
}
