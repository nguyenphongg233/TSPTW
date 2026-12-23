import crypto from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import {
  CreateShareRequestSchema,
  CreateShareResponseSchema,
  ListSharesResponseSchema,
  PublicRouteShareResponseSchema,
  type PublicShareStop,
} from "@tsptw/shared";
import type { AuthRepository } from "../db/auth-repository.js";
import type { JobRepository } from "../db/repository.js";
import { requireAuth, requireScope } from "../middleware/auth.js";
import { sha256Hex } from "../services/auth-service.js";
import { ValidationError } from "../services/inp-validator.js";

export interface SharesRouteDeps {
  repo: JobRepository;
  authRepo: AuthRepository;
}

const JobIdParamsSchema = z.object({
  id: z.string().min(1).max(128),
});

const ShareIdParamsSchema = z.object({
  id: z.string().min(1).max(128),
});

const ShareTokenParamsSchema = z.object({
  token: z.string().min(1).max(256),
});

function setNoStoreHeaders(reply: FastifyReply): void {
  reply.header("Cache-Control", "no-store");
}

export function registerSharesRoutes(app: FastifyInstance, deps: SharesRouteDeps): void {
  const typed = app.withTypeProvider<ZodTypeProvider>();

  typed.post(
    "/api/v1/jobs/:id/share",
    {
      preHandler: [requireAuth, requireScope("jobs:write")],
      schema: {
        params: JobIdParamsSchema,
        body: CreateShareRequestSchema,
        response: {
          201: CreateShareResponseSchema,
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      const owner = deps.repo.getJobOwner(req.params.id);
      if (!owner) {
        throw new ValidationError(404, "JOB_NOT_FOUND", `Job '${req.params.id}' was not found`);
      }

      const user = req.auth.user!;
      if (owner.userId !== user.id && user.role !== "admin") {
        throw new ValidationError(
          403,
          "FORBIDDEN",
          "You do not have permission to share this job",
        );
      }

      const token = crypto.randomBytes(24).toString("hex");
      const tokenHash = sha256Hex(token);
      const expiresAt = new Date(Date.now() + req.body.ttlHours * 3600_000).toISOString();

      const share = deps.authRepo.createRouteShare({
        id: crypto.randomUUID(),
        tokenHash,
        jobId: req.params.id,
        userId: user.id,
        label: req.body.label ?? null,
        expiresAt,
      });

      return reply.code(201).send({
        share,
        token,
        sharePath: `/share/${token}`,
      });
    },
  );

  typed.get(
    "/api/v1/shares",
    {
      preHandler: [requireAuth, requireScope("jobs:read")],
      schema: {
        response: {
          200: ListSharesResponseSchema,
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      const items = deps.authRepo.listRouteSharesByUser(req.auth.user!.id);
      return { items };
    },
  );

  typed.delete(
    "/api/v1/shares/:id",
    {
      preHandler: [requireAuth, requireScope("jobs:write")],
      schema: {
        params: ShareIdParamsSchema,
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      const revoked = deps.authRepo.revokeRouteShare(req.params.id, req.auth.user!.id);
      if (!revoked) {
        throw new ValidationError(
          404,
          "SHARE_NOT_FOUND",
          `Share '${req.params.id}' was not found`,
        );
      }
      return reply.code(200).send({ ok: true });
    },
  );

  typed.get(
    "/api/v1/public/share/:token",
    {
      config: {
        rateLimit: {
          max: 60,
          timeWindow: 60_000,
          keyGenerator: (req: FastifyRequest) => req.ip,
        },
      },
      schema: {
        params: ShareTokenParamsSchema,
        response: {
          200: PublicRouteShareResponseSchema,
        },
      },
    },
    async (req, reply) => {
      setNoStoreHeaders(reply);
      const tokenHash = sha256Hex(req.params.token);
      const share = deps.authRepo.findActiveRouteShareByHash(tokenHash);
      if (!share) {
        throw new ValidationError(
          404,
          "SHARE_NOT_FOUND_OR_EXPIRED",
          "This share link is invalid, expired, or has been revoked",
        );
      }

      const job = deps.repo.getJobById(share.jobId);
      if (!job) {
        throw new ValidationError(404, "JOB_NOT_FOUND", "The shared job is no longer available");
      }

      deps.authRepo.incrementRouteShareViews(share.id);

      const bestSolution =
        job.bestSolutions.length > 0
          ? job.bestSolutions[job.bestSolutions.length - 1]!
          : (job.summary?.bestSolution ?? null);

      const coordsById = new Map(job.coords.map((coord) => [coord.id, coord]));
      const customersById = new Map(job.customers.map((customer) => [customer.id, customer]));
      const stops: PublicShareStop[] = [];

      const depotCoord = coordsById.get(0);
      if (depotCoord) {
        stops.push({
          order: 0,
          customerId: 0,
          name: null,
          x: depotCoord.x,
          y: depotCoord.y,
          e: 0,
          l: 0,
          s: 0,
          arrival: 0,
          finish: 0,
        });
      }

      if (bestSolution) {
        for (let idx = 0; idx < bestSolution.route.length; idx++) {
          const customerId = bestSolution.route[idx]!;
          const customer = customersById.get(customerId);
          const coord = coordsById.get(customerId);
          const e = customer?.e ?? 0;
          const l = customer?.l ?? 0;
          const s = customer?.s ?? 0;
          const rawFinish = bestSolution.finishTime[idx];
          const finish = typeof rawFinish === "number" && Number.isFinite(rawFinish) ? rawFinish : null;
          const arrival = finish !== null ? finish - s : null;

          stops.push({
            order: idx + 1,
            customerId,
            name: null,
            x: coord?.x ?? 0,
            y: coord?.y ?? 0,
            e,
            l,
            s,
            arrival,
            finish,
          });
        }
      }

      return {
        shareId: share.id,
        label: share.label ?? job.instanceLabel,
        instanceLabel: job.instanceLabel,
        coordinateSource: job.coordinateSource,
        feasible: bestSolution ? bestSolution.feasible : job.feasible,
        travelCost: bestSolution ? bestSolution.travelCost : job.bestCost,
        expiresAt: share.expiresAt,
        stops,
      };
    },
  );
}
