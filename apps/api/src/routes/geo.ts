import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { GeoRouteRequestSchema } from "@tsptw/shared";
import type { ApiConfig } from "../config.js";
import { getGeoPreset, listGeoPresets } from "../services/geo-presets.js";
import type { GeoRoutingService } from "../services/geo-routing.js";
import { ValidationError } from "../services/inp-validator.js";

export interface GeoRouteDeps {
  config?: Pick<ApiConfig, "geoRateLimitMax" | "rateLimitWindowMs">;
  geoRouting: GeoRoutingService;
}

const GeoPresetParamsSchema = z.object({
  name: z.string().min(1).max(128),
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

  typed.post(
    "/api/v1/geo/route",
    {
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
      return deps.geoRouting.computeRouteGeometry(req.body.coords);
    },
  );
}
