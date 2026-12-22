import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { GeoRouteRequestSchema, GeoSearchResponseSchema } from "@tsptw/shared";
import type { ApiConfig } from "../config.js";
import type { AuthRepository } from "../db/auth-repository.js";
import { requireScope } from "../middleware/auth.js";
import { sha256Hex, type AuthService } from "../services/auth-service.js";
import { getGeoPreset, listGeoPresets } from "../services/geo-presets.js";
import type { GeoRoutingService } from "../services/geo-routing.js";
import { ValidationError } from "../services/inp-validator.js";

export interface GeoRouteDeps {
  config?: Pick<ApiConfig, "geoRateLimitMax" | "rateLimitWindowMs">;
  geoRouting: GeoRoutingService;
  authRepo?: AuthRepository;
  authService?: AuthService;
}

const GeoPresetParamsSchema = z.object({
  name: z.string().min(1).max(128),
});

const GeoSearchQuerySchema = z.object({
  q: z.string().trim().min(2).max(120),
  limit: z.coerce.number().int().min(1).max(10).default(5),
});

export function registerGeoRoutes(app: FastifyInstance, deps: GeoRouteDeps): void {
  const typed = app.withTypeProvider<ZodTypeProvider>();

  typed.get("/api/v1/geo/presets", async () => {
    return {
      presets: listGeoPresets(),
    };
  });

  typed.get(
    "/api/v1/geo/presets/:name",
    {
      schema: {
        params: GeoPresetParamsSchema,
      },
    },
    async (req) => {
      const preset = getGeoPreset(req.params.name);
      if (!preset) {
        throw new ValidationError(
          404,
          "GEO_PRESET_NOT_FOUND",
          `Geo preset '${req.params.name}' was not found`,
        );
      }
      return preset;
    },
  );

  typed.get(
    "/api/v1/geo/search",
    {
      preHandler: requireScope("geo:read"),
      config: {
        rateLimit: {
          max: deps.config?.geoRateLimitMax ?? 30,
          timeWindow: deps.config?.rateLimitWindowMs ?? 60_000,
          keyGenerator: (req: FastifyRequest) => req.ip,
        },
      },
      schema: {
        querystring: GeoSearchQuerySchema,
        response: {
          200: GeoSearchResponseSchema,
        },
      },
    },
    async (req) => {
      return deps.geoRouting.searchPlaces(req.query.q, req.query.limit);
    },
  );

  typed.post(
    "/api/v1/geo/route",
    {
      preHandler: requireScope("geo:read"),
      config: {
        rateLimit: {
          max: deps.config?.geoRateLimitMax ?? 30,
          timeWindow: deps.config?.rateLimitWindowMs ?? 60_000,
          keyGenerator: (req: FastifyRequest) => req.ip,
        },
      },
      schema: {
        body: GeoRouteRequestSchema,
      },
    },
    async (req) => {
      const result = await deps.geoRouting.computeRouteGeometry(req.body.coords);
      if (deps.authRepo) {
        const now = new Date();
        if (req.auth?.user) {
          deps.authRepo.incrementMonthlyUsage(
            req.auth.user.id,
            now.toISOString().slice(0, 7),
            { geoRoutes: 1 },
          );
        } else if (req.auth?.kind === "guest" && !req.auth.isLegacyAdminKey) {
          deps.authRepo.incrementGuestDailyUsage(
            sha256Hex(req.ip || "127.0.0.1"),
            now.toISOString().slice(0, 10),
            { geoRoutes: 1 },
          );
        }
      }
      return result;
    },
  );
}
